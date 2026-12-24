import test from "node:test";
import assert from "node:assert/strict";
import { PreferenceJournal } from "../src/lib/preference-journal.ts";

const journalKey = "michoplay-pending-writes";

function localStore() {
  const values = new Map<string, string>();
  return {
    values,
    local: {
      getItem: (key: string) => values.has(key) ? values.get(key)! : null,
      setItem: (key: string, value: string) => { values.set(key, String(value)); },
    },
  };
}

test("edits round-trip and are stored under their own key, not inside the journal", () => {
  const { values, local } = localStore();
  const journal = new PreferenceJournal(local, async () => {});
  const playlists = JSON.stringify(Array.from({ length: 200 }, (_, index) => ({ id: index, name: `Playlist ${index}` })));
  journal.write("playlists", playlists);

  assert.equal(journal.read("playlists"), playlists);
  assert.equal(values.get("michoplay-playlists"), playlists);
  // The journal tracks which keys are dirty; duplicating payloads here is what
  // made every save re-serialize megabytes on the main thread.
  assert.ok(!values.get(journalKey)!.includes("Playlist 1"));
  assert.ok(values.get(journalKey)!.length < 200);
});

test("a stale snapshot cannot overwrite an edit that has not been persisted yet", () => {
  const journal = new PreferenceJournal(localStore().local, async () => {});
  journal.write("playlists", "[\"mine\"]");
  journal.hydrate({ playlists: "[\"stale\"]", favorites: "[1,2,3]" });
  assert.equal(journal.read("playlists"), "[\"mine\"]");
  assert.equal(journal.read("favorites"), "[1,2,3]");
});

test("flushing persists every pending key once and clears the journal", async () => {
  const persisted: [string, string][] = [];
  const journal = new PreferenceJournal(localStore().local, async (key, value) => { persisted.push([key, value]); });
  journal.write("one", "1");
  journal.write("two", "2");
  await journal.flush();

  assert.deepEqual(persisted.sort(), [["one", "1"], ["two", "2"]]);
  assert.equal(journal.status().pending, 0);
  assert.equal(journal.read("one"), "1");
  await journal.flush();
  assert.equal(persisted.length, 2);
});

test("an edit made during a persist is kept pending and retried", async () => {
  const persisted: string[] = [];
  const { local } = localStore();
  let journal: PreferenceJournal;
  journal = new PreferenceJournal(local, async (key, value) => {
    persisted.push(value);
    if (value === "first") journal.write(key, "second");
  });
  journal.write("playlists", "first");
  await journal.flush();

  assert.deepEqual(persisted, ["first", "second"]);
  assert.equal(journal.status().pending, 0);
  assert.equal(journal.read("playlists"), "second");
});

test("a journal written before values moved out still recovers a lost edit", () => {
  const { local } = localStore();
  local.setItem(journalKey, JSON.stringify({
    lost: { version: "v1", value: "recovered" },
    landed: { version: "v2", value: "superseded" },
  }));
  local.setItem("michoplay-landed", "newer");
  const journal = new PreferenceJournal(local, async () => {});

  assert.equal(journal.read("lost"), "recovered");
  assert.equal(journal.read("landed"), "newer");
  assert.equal(journal.status().pending, 2);
});

test("a marker with no stored value is dropped instead of stalling the drain", async () => {
  const { local } = localStore();
  local.setItem(journalKey, JSON.stringify({ ghost: { version: "v1" } }));
  const journal = new PreferenceJournal(local, async () => { throw new Error("nothing to persist"); });

  await journal.flush();
  assert.equal(journal.status().pending, 0);
});

test("a corrupt journal is reported rather than silently dropping saved work", () => {
  const { local } = localStore();
  local.setItem(journalKey, "{not json");
  const journal = new PreferenceJournal(local, async () => {});
  assert.throws(() => journal.read("playlists"), /need recovery/);
});
