import assert from "node:assert/strict";
import { test } from "node:test";
import { sourceId, pageSourceId, readCollectionUsage, compareCollectionUsage } from "../src/app/playbackSource.ts";

test("overlapping library sources retain separate identities", () => {
  const playlist = pageSourceId({ section: "Playlists", detail: { kind: "playlist", key: "shared", title: "Mix" } });
  const folder = pageSourceId({ section: "Home", detail: { kind: "folder", key: "shared", title: "Mix" } });
  assert.notEqual(playlist, folder);
  assert.notEqual(playlist, pageSourceId({ section: "Songs" }));
  assert.notEqual(pageSourceId({ section: "Favorites" }), pageSourceId({ section: "Songs" }));
  assert.equal(folder, pageSourceId({ section: "Folders", detail: { kind: "folder", key: "shared", title: "Renamed" } }));
  assert.notEqual(sourceId("playlist", 'a:b'), sourceId("playlist:a", 'b'));
});

test("frequently played sorting prefers play count then last played, with unplayed last", () => {
  const usage = readCollectionUsage({ a: { plays: 3, lastPlayedAt: 10 }, b: { plays: 1, lastPlayedAt: 100 }, c: { plays: 3, lastPlayedAt: 20 } });
  assert.deepEqual(["unplayed", "b", "a", "c"].sort((a, b) => compareCollectionUsage(usage, a, b)), ["c", "a", "b", "unplayed"]);
  assert.equal(compareCollectionUsage(usage, "unknown", "unplayed"), 0);
  const updated = { ...usage, unplayed: { plays: 1, lastPlayedAt: 200 } };
  assert.deepEqual(["unplayed", "b"].sort((a, b) => compareCollectionUsage(updated, a, b)), ["unplayed", "b"]);
});

test("invalid saved usage cannot corrupt library sorting", () => {
  for (const value of [null, [], false, "broken"]) assert.deepEqual(readCollectionUsage(value), {});
  assert.deepEqual(readCollectionUsage({
    good: { plays: 2, lastPlayedAt: 123 }, negative: { plays: -1, lastPlayedAt: 123 },
    invalidDate: { plays: 1, lastPlayedAt: Infinity }, invalidCount: { plays: "3", lastPlayedAt: 2 },
  }), { good: { plays: 2, lastPlayedAt: 123 } });
});
