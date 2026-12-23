import type { CloudPlaylist } from "./backend";

export type SongMetadata = { title: string; artist: string; source_url?: string; image_url?: string; spotify_url?: string };
export type LibraryMutation =
  | { kind: "playlist-save"; playlistId: string; name: string; create?: boolean }
  | { kind: "playlist-delete"; playlistId: string }
  | { kind: "song-add"; playlistId: string; entryId: string; song: SongMetadata; position: number }
  | { kind: "song-delete"; playlistId: string; entryId?: string; song: SongMetadata }
  | { kind: "favorite"; song: SongMetadata; saved: boolean };
export type RejectedMutation = { id: string; change: LibraryMutation; message: string };
export type QueuedMutation = { id: string; change: LibraryMutation };
type Store = { read: <T>(key: string, fallback: T) => T; write: (key: string, value: string) => void; flush?: () => Promise<void> };
export type SyncRequest = <T>(path: string, options?: { method?: string; body?: unknown }) => Promise<T>;

export function songIdentity(song: { title: string; artist: string }) {
  const normalize = (value: string) => value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
  return `${normalize(song.title)}\0${normalize(song.artist)}`;
}

/** Persists intent before networking; a single drain per account preserves edit order. */
export class LibraryOutbox {
  private flights = new Map<string, Promise<void>>();
  private store: Store;
  constructor(store: Store) { this.store = store; }
  private key(userId: string) { return `account-${userId}-library-outbox`; }
  pending(userId: string) { return this.store.read<QueuedMutation[]>(this.key(userId), []); }
  rejected(userId: string) { return this.store.read<RejectedMutation[]>(`${this.key(userId)}-rejected`, []); }
  dismiss(userId: string, id: string) { this.store.write(`${this.key(userId)}-rejected`, JSON.stringify(this.rejected(userId).filter((entry) => entry.id !== id))); }
  retry(userId: string, id: string, change: LibraryMutation) {
    if (!this.enqueue(userId, change)) return false;
    this.dismiss(userId, id);
    return true;
  }
  private reject(userId: string, entry: QueuedMutation, message: string) {
    this.store.write(`${this.key(userId)}-rejected`, JSON.stringify([...this.rejected(userId).filter((item) => item.id !== entry.id), { ...entry, message }]));
  }
  enqueue(userId: string, change: LibraryMutation) {
    const issue = validateMutation(change);
    if (issue) { this.reject(userId, { id: crypto.randomUUID(), change }, issue); return false; }
    this.store.write(this.key(userId), JSON.stringify([...this.pending(userId), { id: crypto.randomUUID(), change }]));
    return true;
  }
  flush(userId: string, request: SyncRequest, active = () => true): Promise<void> {
    const prior = this.flights.get(userId);
    if (prior) return prior;
    const flight = this.drain(userId, request, active).finally(() => { this.flights.delete(userId); });
    this.flights.set(userId, flight);
    return flight;
  }
  private async drain(userId: string, request: SyncRequest, active: () => boolean) {
    while (active()) {
      await this.store.flush?.();
      const item = this.pending(userId)[0];
      if (!item) return;
      for (let attempt = 0; ; attempt++) {
        try { await applyMutation(item.change, request); break; }
        catch (error) {
          if (attempt < 2 && statusOf(error) === 409) continue;
          if ([400, 409, 422].includes(Number(statusOf(error)))) {
            this.reject(userId, item, statusOf(error) === 409 ? "This change conflicts with the cloud library. Review it before retrying." : "This change contains details the server could not save. Edit them and retry.");
            await this.store.flush?.();
            break;
          }
          throw error;
        }
      }
      // Re-read so edits appended while the request was in flight survive.
      this.store.write(this.key(userId), JSON.stringify(this.pending(userId).filter((entry) => entry.id !== item.id)));
      await this.store.flush?.();
    }
  }
}
function statusOf(error: unknown) { return error && typeof error === "object" && "status" in error ? error.status : null; }
async function applyMutation(change: LibraryMutation, request: SyncRequest) {
  if (change.kind === "favorite") {
    if (change.saved) await request("/favorites", { method: "POST", body: change.song });
    else {
      const { data } = await request<{ data: { id: string; title: string; artist: string }[] }>("/favorites");
      const favorite = data.find((song) => songIdentity(song) === songIdentity(change.song));
      if (favorite) await request(`/favorites/${favorite.id}`, { method: "DELETE" }).catch((error) => { if (statusOf(error) !== 404) throw error; });
    }
    return;
  }
  if (change.kind === "playlist-save") {
    let playlist: CloudPlaylist;
    try { playlist = (await request<{ data: CloudPlaylist }>(`/playlists/${change.playlistId}`)).data; }
    catch (error) {
      if (statusOf(error) !== 404) throw error;
      if (change.create === false) return;
      await request("/playlists", { method: "POST", body: { id: change.playlistId, name: change.name } });
      return;
    }
    if (playlist.name !== change.name) await request(`/playlists/${change.playlistId}`, { method: "PUT", body: { name: change.name, base_revision: playlist.revision } });
    return;
  }
  let playlist: CloudPlaylist;
  try { playlist = (await request<{ data: CloudPlaylist }>(`/playlists/${change.playlistId}`)).data; }
  catch (error) { if (statusOf(error) === 404) return; throw error; }
  if (change.kind === "playlist-delete") {
    await request(`/playlists/${playlist.id}`, { method: "DELETE", body: { base_revision: playlist.revision } });
  } else if (change.kind === "song-add") {
    if (playlist.songs.some((song) => song.id === change.entryId || songIdentity(song) === songIdentity(change.song))) return;
    await request(`/playlists/${playlist.id}/songs`, { method: "POST", body: { ...change.song, entry_id: change.entryId, position: change.position, base_revision: playlist.revision } });
  } else {
    const song = playlist.songs.find((song) => change.entryId ? song.id === change.entryId : songIdentity(song) === songIdentity(change.song));
    if (song) await request(`/playlists/${playlist.id}/songs/${song.id}`, { method: "DELETE", body: { base_revision: playlist.revision } });
  }
}

export function acknowledgeEvents<T extends { id: string }>(latest: T[], acknowledged: string[]) {
  const sent = new Set(acknowledged);
  return latest.filter((event) => !sent.has(event.id));
}

export function reconcileLibrary<T extends { id: number; title: string; artist: string }>(
  tracks: T[], localPlaylists: { id: string; name: string; trackIds: number[] }[], localFavorites: number[],
  prior: { playlists: Record<string, { entries: Record<string, string> }>; favorites: Record<string, string> },
  remotePlaylists: CloudPlaylist[], remoteFavorites: { id: string; title: string; artist: string }[],
) {
  const byIdentity = new Map(tracks.map((track) => [songIdentity(track), track.id]));
  const mapped = remotePlaylists.map((playlist) => ({
    id: playlist.id, name: playlist.name,
    trackIds: playlist.songs.flatMap((song) => { const id = byIdentity.get(songIdentity(song)); return id === undefined ? [] : [id]; }),
  }));
  const remoteIds = new Set(remotePlaylists.map((playlist) => playlist.id));
  const playlists = localPlaylists.filter((playlist) => !remoteIds.has(playlist.id) && !(playlist.id in prior.playlists));
  for (const playlist of mapped) {
    const local = localPlaylists.find((item) => item.id === playlist.id);
    const owned = prior.playlists[playlist.id]?.entries ?? {};
    const localOnly = local?.trackIds.filter((id) => !owned[String(id)] && !playlist.trackIds.includes(id)) ?? [];
    playlists.push({ ...playlist, trackIds: [...playlist.trackIds, ...localOnly] });
  }
  const remoteFavoriteIds = remoteFavorites.flatMap((song) => { const id = byIdentity.get(songIdentity(song)); return id === undefined ? [] : [id]; });
  const favorites = [...new Set([...localFavorites.filter((id) => !prior.favorites[String(id)]), ...remoteFavoriteIds])];
  return { playlists, favorites };
}

function validateMutation(change: LibraryMutation): string | null {
  const valid = (value: string, max: number) => value.trim().length > 0 && [...value].length <= max;
  if (change.kind === "playlist-save" && !valid(change.name, 255)) return "Use a playlist name between 1 and 255 characters.";
  if ("song" in change && (!valid(change.song.title, 255) || !valid(change.song.artist, 255))) return "Use a song title and artist between 1 and 255 characters.";
  if ("song" in change) for (const value of [change.song.source_url, change.song.image_url, change.song.spotify_url]) {
    if (!value) continue;
    try { if (value.length > 2048 || new URL(value).protocol !== "https:") return "Song links must be valid HTTPS addresses."; }
    catch { return "Song links must be valid HTTPS addresses."; }
  }
  return null;
}
