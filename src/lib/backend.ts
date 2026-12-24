import { isTauri } from "@tauri-apps/api/core";
import { fetch as nativeFetch } from "@tauri-apps/plugin-http";
import { credential, saveCredential } from "./credentials";
import { requestJson } from "./http-request";

export type BackendUser = { id: string; name: string; email: string; created_at: string | null };
export type BackendSettings = {
  cloud_sync_enabled: boolean;
  playlist_sync_enabled: boolean;
  listening_history_enabled: boolean;
  analytics_sync_enabled: boolean;
  timezone: string;
};
export type BackendSession = { id: number; name: string; current: boolean; last_used_at: string | null; expires_at: string | null; created_at: string };

export class BackendError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: string) {
    super(message);
    this.name = "BackendError";
  }
}

export function backendApiUrl(path: string): string {
  const configured = import.meta.env.VITE_MICHOPLAY_API_URL?.trim();
  if (!configured) throw new BackendError("MichoPlay’s API URL is missing from the app configuration.", 0);
  try {
    const base = new URL(configured);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
    const privateLan = /^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(base.hostname);
    const devHttpAllowed = import.meta.env.DEV && (loopback || privateLan) && base.protocol === "http:";
    if ((base.protocol !== "https:" && !devHttpAllowed) || base.username || base.password) throw new Error();
    return `${base.origin}/api${path.startsWith("/") ? path : `/${path}`}`;
  } catch {
    throw new BackendError("MichoPlay’s API URL is invalid. Check the app configuration.", 0);
  }
}

export function apiToken(): string | null {
  return credential("api-token");
}

export function saveApiToken(token: string | null) {
  return saveCredential("api-token", token);
}

export async function backendRequest<T>(path: string, options: {
  method?: string;
  body?: unknown;
  token?: string | null;
  auth?: boolean;
} = {}): Promise<T> {
  const url = backendApiUrl(path);
  const method = (options.method ?? "GET").toUpperCase();
  const token = options.token === undefined ? apiToken() : options.token;
  const headers: Record<string, string> = { Accept: "application/json" };
  // The API rejects any write without a JSON content type, including ones that
  // send nothing — logout and the dashboard ticket both post an empty body.
  if (options.body !== undefined || method === "POST" || method === "PUT" || method === "PATCH") {
    headers["Content-Type"] = "application/json";
  }
  if (options.auth !== false && token) headers.Authorization = `Bearer ${token}`;

  let response: Awaited<ReturnType<typeof requestJson>>;
  try {
    response = await requestJson(isTauri() ? nativeFetch : window.fetch.bind(window), url, {
      method,
      headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
  } catch (error) {
    if (error instanceof Error && error.message === "request_timeout") throw new BackendError("MichoPlay took too long to respond. Please try again.", 0);
    throw new BackendError("Could not reach MichoPlay. Check your connection and try again.", 0);
  }

  const payload = response.payload;
  if (!response.ok) {
    if (response.status === 401 && options.auth !== false && token && token === apiToken()) {
      window.dispatchEvent(new Event("michoplay-session-expired"));
    }
    const record = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
    const message = response.status >= 500
      ? "MichoPlay ran into a problem while saving that. Please try again."
      : response.status === 401
        ? "Your MichoPlay session expired. Sign in again."
        : response.status === 403
          ? "This feature is turned off in your privacy settings."
          : typeof record.message === "string"
            ? record.message
            : "MichoPlay couldn’t complete that request. Try again.";
    throw new BackendError(message, response.status, typeof record.code === "string" ? record.code : undefined);
  }
  if (response.status !== 204 && (!payload || typeof payload !== "object")) throw new BackendError("MichoPlay returned an incomplete response. Please try again.", 502);
  return payload as T;
}

export async function backendData<T>(path: string, options?: Parameters<typeof backendRequest>[1]): Promise<T> {
  const response = await backendRequest<{ data: T }>(path, options);
  if (!response || !("data" in response)) throw new BackendError("MichoPlay returned an incomplete response. Please try again.", 502);
  return response.data;
}

export const backend = {
  user: () => backendData<BackendUser>("/user"),
  dashboardAccessUrl: () => backendData<{ url: string }>("/dashboard/access-ticket", { method: "POST" }),
  logout: () => backendRequest<void>("/auth/logout", { method: "POST" }),
  settings: () => backendData<BackendSettings>("/settings"),
  updateSettings: (settings: Partial<BackendSettings>) => backendData<BackendSettings>("/settings", { method: "PATCH", body: settings }),
  sessions: () => backendData<BackendSession[]>("/sessions"),
  revokeSession: (id: number) => backendRequest<void>(`/sessions/${id}`, { method: "DELETE" }),
  registerDevice: (device: { id: string; name: string; platform: string }) => backendData("/devices", { method: "POST", body: device }),
  shareSong: (song: { title: string; artist: string }) => backendData<{ type: "song"; share_url: string; expires_at: string | null }>("/shares/songs", { method: "POST", body: { title: song.title, artist: song.artist } }),
  sharePlaylist: (playlist: { title: string; description?: string | null; songs: { title: string; artist: string }[] }) => backendData<{ type: "playlist"; share_url: string; expires_at: string | null }>("/shares/playlists", { method: "POST", body: { title: playlist.title, ...(playlist.description !== undefined ? { description: playlist.description } : {}), songs: playlist.songs.map((song) => ({ title: song.title, artist: song.artist })) } }),
  revokeShare: (token: string) => backendRequest<void>(`/shares/${encodeURIComponent(token)}`, { method: "DELETE" }),
  favorites: () => backendData<{ id: string; title: string; artist: string; source_url?: string | null; image_url?: string | null; spotify_url?: string | null; created_at: string }[]>("/favorites"),
  addFavorite: (song: { title: string; artist: string; source_url?: string; image_url?: string; spotify_url?: string }) => backendData<{ id: string; title: string; artist: string; source_url?: string | null; image_url?: string | null; spotify_url?: string | null }>("/favorites", { method: "POST", body: song }),
  removeFavorite: (id: string) => backendRequest<void>(`/favorites/${encodeURIComponent(id)}`, { method: "DELETE" }),
  playlists: () => backendData<CloudPlaylist[]>("/playlists"),
  createPlaylist: (playlist: { id: string; name: string; description?: string | null }) => backendData<CloudPlaylist>("/playlists", { method: "POST", body: playlist }),
  updatePlaylist: (id: string, revision: number, changes: { name?: string; description?: string | null }) => backendData<CloudPlaylist>(`/playlists/${id}`, { method: "PUT", body: { ...changes, base_revision: revision } }),
  deletePlaylist: (id: string, revision: number) => backendRequest<void>(`/playlists/${id}`, { method: "DELETE", body: { base_revision: revision } }),
  addPlaylistSong: (id: string, revision: number, song: { entry_id: string; title: string; artist: string; position: number; source_url?: string; image_url?: string; spotify_url?: string }) => backendData<{ id: string; song_id: string; position: number; playlist_revision: number }>(`/playlists/${id}/songs`, { method: "POST", body: { ...song, base_revision: revision } }),
  removePlaylistSong: (id: string, entryId: string, revision: number) => backendRequest<void>(`/playlists/${id}/songs/${entryId}`, { method: "DELETE", body: { base_revision: revision } }),
  listeningEvents: (events: ListeningEvent[]) => backendData<{ accepted: number; received: number }>("/listening/events/batch", { method: "POST", body: { events } }),
  listeningHistory: (cursor?: string | null) => backendRequest<{ data: RemoteListeningEvent[]; next_cursor: string | null }>(`/listening/history${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`),
  clearListeningHistory: () => backendRequest<void>("/listening/history", { method: "DELETE" }),
  stats: (metric = "summary", period = "month", timezone?: string) => backendRequest<{ data: Record<string, unknown>; period: { start: string | null; end: string | null; timezone: string }; last_synced_at: string | null }>(`/stats/${metric}?period=${encodeURIComponent(period)}${timezone ? `&timezone=${encodeURIComponent(timezone)}` : ""}`),
  sharedSong: (token: string) => backendData<SharedSong>(`/shared/songs/${encodeURIComponent(token)}`, { auth: false }),
  sharedPlaylist: (token: string) => backendData<SharedPlaylist>(`/shared/playlists/${encodeURIComponent(token)}`, { auth: false }),
};

export type CloudPlaylist = {
  id: string;
  name: string;
  description: string | null;
  revision: number;
  songs: { id: string; song_id: string; title: string; artist: string; position: number; source_url?: string | null; image_url?: string | null; spotify_url?: string | null }[];
  created_at: string;
  updated_at: string;
};
export type ListeningEvent = {
  id: string; title: string; artist: string; started_at: string; ended_at: string;
  listened_ms: number; duration_ms: number; completed: boolean; skipped: boolean;
  repeated: boolean; playback_source: "library" | "playlist" | "favorites" | "discovery" | "queue" | "unknown";
  timezone: string; private_session?: boolean;
  device_id?: string;
  playlist_id?: string | null;
};
export type RemoteListeningEvent = ListeningEvent & { id: string; created_at: string; updated_at: string };
export type SharedSong = { type: "song"; title: string; artist: string; created_at: string; expires_at: string | null };
export type SharedPlaylist = { type: "playlist"; title: string; description: string | null; songs: { title: string; artist: string }[]; created_at: string; expires_at: string | null };
