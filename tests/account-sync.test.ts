import test from "node:test";
import assert from "node:assert/strict";
import { LibraryOutbox, acknowledgeEvents, reconcileLibrary, type SyncRequest } from "../src/lib/account-sync.ts";
import { requestJson } from "../src/lib/http-request.ts";

function queueStore() {
  const values = new Map<string, string>();
  return { read: <T>(key: string, fallback: T): T => values.has(key) ? JSON.parse(values.get(key)!) as T : fallback, write: (key: string, value: string) => { values.set(key, value); } };
}

test("offline edits survive failure and drain in order without losing edits added during upload", async () => {
  const store = queueStore();
  const outbox = new LibraryOutbox(store);
  outbox.enqueue("one", { kind: "favorite", saved: true, song: { title: "First", artist: "Artist" } });
  await assert.rejects(outbox.flush("one", async () => { throw new Error("offline"); }));
  assert.equal(outbox.pending("one").length, 1);
  const sent: string[] = [];
  const request: SyncRequest = async (_path, options) => {
    const title = (options?.body as { title: string }).title;
    sent.push(title);
    if (title === "First") outbox.enqueue("one", { kind: "favorite", saved: true, song: { title: "Second", artist: "Artist" } });
    return {} as never;
  };
  await outbox.flush("one", request);
  assert.deepEqual(sent, ["First", "Second"]);
  assert.deepEqual(outbox.pending("one"), []);
});

test("account queues are isolated and stop after sign-out", async () => {
  const outbox = new LibraryOutbox(queueStore());
  const change = { kind: "favorite" as const, saved: true, song: { title: "Song", artist: "Artist" } };
  outbox.enqueue("one", change); outbox.enqueue("two", change);
  let signedIn = true;
  const request: SyncRequest = async () => { signedIn = false; return {} as never; };
  await outbox.flush("one", request, () => signedIn);
  assert.equal(outbox.pending("one").length, 0);
  assert.equal(outbox.pending("two").length, 1);
});

test("playlist conflict refreshes the revision before retrying", async () => {
  const outbox = new LibraryOutbox(queueStore());
  outbox.enqueue("one", { kind: "song-add", playlistId: "playlist", entryId: "entry", song: { title: "Song", artist: "Artist" }, position: 0 });
  let reads = 0;
  const revisions: number[] = [];
  const request: SyncRequest = async (_path, options) => {
    if (!options) return { data: { id: "playlist", name: "Playlist", songs: [], revision: ++reads } } as never;
    const revision = (options.body as { base_revision: number }).base_revision;
    revisions.push(revision);
    if (revision === 1) throw { status: 409 };
    return {} as never;
  };
  await outbox.flush("one", request);
  assert.deepEqual(revisions, [1, 2]);
});

test("remote removals replace previously synced entries while preserving device-only music", () => {
  const tracks = [{ id: 1, title: "Removed", artist: "Artist" }, { id: 2, title: "Local only", artist: "Artist" }];
  const state = reconcileLibrary(tracks, [{ id: "deleted", name: "Deleted", trackIds: [1] }, { id: "kept", name: "Old", trackIds: [1, 2] }], [1, 2], { playlists: { deleted: { entries: { "1": "entry" } }, kept: { entries: { "1": "entry" } } }, favorites: { "1": "song" } }, [{ id: "kept", name: "New", songs: [], revision: 3, description: null, created_at: "", updated_at: "" }], []);
  assert.deepEqual(state.playlists, [{ id: "kept", name: "New", trackIds: [2] }]);
  assert.deepEqual(state.favorites, [2]);
});

test("acknowledging a batch preserves events appended while it was uploading", () => {
  assert.deepEqual(acknowledgeEvents([{ id: "sent" }, { id: "new" }], ["sent"]), [{ id: "new" }]);
});

test("backend timeout releases a request even when native fetch ignores cancellation", async () => {
  await assert.rejects(requestJson((() => new Promise(() => {})) as typeof fetch, "https://example.test", {}, 5), /request_timeout/);
});

test("backend timeout also covers a stalled response body", async () => {
  const fetcher = (async () => ({ status: 200, ok: true, json: () => new Promise(() => {}) })) as unknown as typeof fetch;
  await assert.rejects(requestJson(fetcher, "https://example.test", {}, 5), /request_timeout/);
});

test("sign-out cannot be undone by an older credential write completing late", async () => {
  const { SecureSession } = await import("../src/lib/secure-session.ts");
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const persisted: (string | null)[] = [];
  const session = new SecureSession(async (_key, value) => { if (value) await pending; persisted.push(value); });
  const signingIn = session.save("token", "secret");
  const signingOut = session.save("token", null);
  assert.equal(session.get("token"), null);
  release();
  await Promise.all([signingIn, signingOut]);
  assert.equal(session.get("token"), null);
  assert.deepEqual(persisted, ["secret", null]);
});

test("an offline rename does not recreate a playlist deleted on another device", async () => {
  const outbox = new LibraryOutbox(queueStore());
  outbox.enqueue("one", { kind: "playlist-save", playlistId: "deleted", name: "Renamed", create: false });
  const calls: string[] = [];
  const request: SyncRequest = async (path, options) => {
    calls.push(`${options?.method ?? "GET"} ${path}`);
    throw { status: 404 };
  };
  await outbox.flush("one", request);
  assert.deepEqual(calls, ["GET /playlists/deleted"]);
  assert.deepEqual(outbox.pending("one"), []);
});
