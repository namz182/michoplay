import { invoke as invokeRaw } from "@tauri-apps/api/core";

/**
 * Tauri rejects with the Rust `Err(String)` rather than an Error. Call sites
 * branch on `instanceof Error` before showing a message, so a bare string gets
 * discarded and reported as a generic failure — which hides the real cause.
 */
export function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  return invokeRaw<T>(command, args).catch((reason: unknown) => {
    if (reason instanceof Error) throw reason;
    const detail = typeof reason === "string" ? reason.trim() : "";
    throw new Error(detail || "MichoPlay couldn’t complete that request.");
  });
}

export type Folder = { path: string; name: string };
export type Track = {
  id: number; path: string; title: string; artist: string; album: string; genre?: string; releaseDate: string; addedAt: number; durationMs: number;
  folderPath: string; folderName: string; rootPath: string; folders: Folder[]; artworkKey: string | null;
  hasLyrics: boolean;
};
export type PlayerSnapshot = {
  currentTrackId: number | null; isPlaying: boolean; positionMs: number; durationMs: number;
  volume: number; shuffle: boolean; repeatMode: "off" | "all" | "one";
  queue: number[]; priorityQueue: number[]; autoplay: boolean;
  sleepTimerRemainingMs: number | null; sleepTimerAtTrackEnd: boolean;
  equalizerBands: number[]; equalizerEnabled: boolean; visualizerBands: number[];
};
export type YoutubeSearchResult = { id: string; title: string; artist?: string | null; url: string; thumbnail: string | null; durationSeconds: number | null; isPlaylist: boolean; hasLyrics: boolean };
export type SpotifySong = { id: string; title: string; artist: string; thumbnailUrl?: string | null; durationSeconds?: number | null };
export type SpotifyPublicMetadata = { title: string; thumbnailUrl?: string | null; author?: string | null; kind: "track" | "album" | "playlist"; songs: SpotifySong[]; totalTracks?: number | null };
export type SpotifySongsPage = { songs: SpotifySong[]; totalTracks?: number | null };
export type LyricsData = { text: string | null; offsetMs: number; source: string | null; savedToFile?: boolean };
export type LyricsSearchResult = { id: number; trackName: string; artistName: string; albumName: string; duration: number | null; instrumental: boolean; plainLyrics: string | null; syncedLyrics: string | null };
export type YoutubeDownloadPlaylist = { id: string; title: string; index: number; total: number };
export type YoutubeDownloadPhase = "queued" | "preparing" | "fetching" | "downloading" | "processing" | "metadata" | "lyrics" | "verifying" | "saving" | "paused" | "completed" | "failed" | "cancelled";
export type YoutubeDownload = { id: string; title: string; artist?: string | null; url: string; thumbnail: string | null; isPlaylist: boolean; playlist?: YoutubeDownloadPlaylist | null; status: "queued" | "downloading" | "paused" | "completed" | "failed" | "cancelled"; phase: YoutubeDownloadPhase; percent: number | null; downloadedBytes: number | null; totalBytes: number | null; totalBytesEstimated: boolean; speedBytesPerSecond: number | null; etaSeconds: number | null; message: string; filePaths?: string[] };
export type CloudListeningContext = { ownerId: string; deviceId: string; timezone: string; playbackSource: string; playlistId: string | null };
export type NativeListeningEvent = { id: string; ownerId: string; deviceId: string; timezone: string; title: string; artist: string; startedAtMs: number; endedAtMs: number; listenedMs: number; durationMs: number; playbackSource: "library" | "playlist" | "favorites" | "discovery" | "queue" | "unknown"; playlistId: string | null; repeated: boolean };

export const api = {
  listeningSetContext: (context: CloudListeningContext | null) => invoke<void>("listening_set_context", { context }),
  listeningPending: (ownerId: string) => invoke<NativeListeningEvent[]>("listening_pending", { ownerId }),
  listeningAcknowledge: (ownerId: string, ids: string[]) => invoke<void>("listening_acknowledge", { ownerId, ids }),
  appDataLoad: () => invoke<Record<string, string>>("app_data_load"),
  appDataMigrate: (entries: Record<string, string>) => invoke<void>("app_data_migrate", { entries }),
  appDataSave: (key: string, value: string) => invoke<void>("app_data_save", { key, value }),
  scanFolder: (folder: string) => invoke<Track[]>("library_scan_folder", { folder }),
  cancelScan: () => invoke<void>("library_cancel_scan"),
  openAudioFiles: (paths: string[]) => invoke<Track[]>("library_open_audio_files", { paths, play: true }),
  addAudioFiles: (paths: string[]) => invoke<Track[]>("library_open_audio_files", { paths, play: false }),
  takePendingAudioOpens: () => invoke<string[]>("take_pending_audio_opens"),
  takeOpenedAudio: () => invoke<string[]>("media_take_opened_audio"),
  setDefaultPlayer: () => invoke<void>("system_set_default_player"),
  importFiles: (files: { name: string; dataBase64: string }[]) => invoke<string>("library_import_audio_files", { files }),
  importAndPlayFiles: (files: { name: string; dataBase64: string }[]) => invoke<Track[]>("library_import_and_play_audio_files", { files }),
  importDirectory: () => invoke<string>("library_import_directory"),
  discoverMusicFolders: () => invoke<string[]>("library_discover_music_folders"),
  pickAudioFiles: () => invoke<string[]>("library_pick_audio_files"),
  shareText: (title: string, text: string, url: string) => invoke<void>("media_share_text", { title, text, url }),
  youtubeMusicDirectory: () => invoke<string>("youtube_music_directory"),
  spotifyPublicMetadata: (url: string) => invoke<SpotifyPublicMetadata>("spotify_public_metadata", { url }),
  spotifyPlaylistSongsPage: (url: string, offset: number) => invoke<SpotifySongsPage>("spotify_playlist_songs_page", { url, offset }),
  nativePlayerSheet: (kind: "volume" | "equalizer", volume: number, equalizerBands: number[], equalizerEnabled: boolean) => invoke<void>("native_player_sheet", { kind, volume: Math.round(volume * 100), equalizerBands: equalizerBands.map(Math.round), equalizerEnabled }),
  screenAwake: (enabled: boolean) => invoke<void>("screen_awake_set", { enabled }),
  backgroundApp: () => invoke<void>("native_background_app"),
  haptic: (style: "click" | "tick" | "confirm" | "dismiss" = "click") => invoke<void>("native_haptic", { style }),
  pickMusicFolder: () => invoke<{ path: string; count: number; name: string }>("library_pick_music_folder"),
  youtubeSearch: (query: string, limit = 15, offset = 0, includeLyrics = false, playlistItems = false) => invoke<YoutubeSearchResult[]>("youtube_search", { query, limit, offset, includeLyrics, playlistItems }),
  youtubeDownloadsState: () => invoke<YoutubeDownload[]>("youtube_downloads_state"),
  youtubeDownloadSetConcurrency: (maxConcurrent: number) => invoke<void>("youtube_download_set_concurrency", { maxConcurrent }),
  youtubeDownloadEnqueue: (url: string, title: string, thumbnail: string | null, isPlaylist: boolean, playlist?: YoutubeDownloadPlaylist, artist?: string) => invoke<YoutubeDownload>("youtube_download_enqueue", { url, title, thumbnail, isPlaylist, playlist: playlist ?? null, artist: artist ?? null }),
  youtubeDownloadPause: (id: string) => invoke<void>("youtube_download_pause", { id }),
  youtubeDownloadResume: (id: string) => invoke<void>("youtube_download_resume", { id }),
  youtubeDownloadCancel: (id: string) => invoke<void>("youtube_download_cancel", { id }),
  youtubeDownloadRemove: (id: string) => invoke<void>("youtube_download_remove", { id }),
  mediaUpdate: (track: { title: string; artist: string } | null, isPlaying: boolean, durationMs: number, positionMs: number, artworkDataUrl?: string | null) => invoke<void>("media_update", {
    title: track?.title ?? null,
    artist: track?.artist ?? null,
    isPlaying,
    durationMs,
    positionMs,
    artworkDataUrl: artworkDataUrl ?? null,
  }),
  mediaStop: () => invoke<void>("media_stop"),
  lyricsRead: (trackId: number) => invoke<LyricsData>("lyrics_read", { trackId }),
  lyricsSearch: (trackId: number, query = "") => invoke<LyricsSearchResult[]>("lyrics_search", { trackId, query }),
  lyricsImport: (trackId: number, text: string, sourceId: number) => invoke<LyricsData>("lyrics_import", { trackId, text, sourceId }),
  lyricsSetOffset: (trackId: number, offsetMs: number) => invoke<number>("lyrics_set_offset", { trackId, offsetMs }),
  embedDownloadedLyrics: (paths: string[]) => invoke<string[]>("embed_downloaded_lyrics", { paths }),
  mediaTakePendingActions: () => invoke<string[]>("media_take_pending_actions"),
  mediaTakePendingShortcut: () => invoke<string | null>("media_take_pending_shortcut"),
  refresh: (folders: string[], force = false) => invoke<Track[]>("library_refresh", { folders, force }),
  librarySavedRoots: () => invoke<string[]>("library_saved_roots"),
  cachedTracks: () => invoke<Track[]>("library_cached_tracks"),
  updateTrackMetadata: (trackId: number, metadata: Pick<Track, "title" | "artist" | "album" | "releaseDate">) => invoke<{ track: Track; savedToFile: boolean; writeError?: string | null }>("library_update_track_metadata", { trackId, metadata }),
  deleteTrack: (trackId: number) => invoke<Track[]>("library_delete_track", { trackId }),
  removeFolder: (folder: string) => invoke<Track[]>("library_remove_folder", { folder }),
  artwork: (artworkKey: string) => invoke<string | null>("library_artwork", { artworkKey }),
  state: () => invoke<PlayerSnapshot>("player_state"),
  audioAmplitude: () => invoke<number>("player_audio_amplitude"),
  play: (trackId: number) => invoke<void>("player_play_track", { trackId }),
  playCollection: (trackIds: number[], startId: number, restorePositionMs?: number) => invoke<void>("player_play_collection", { trackIds, startId, restorePositionMs }),
  toggle: () => invoke<void>("player_toggle"),
  setPlaying: (isPlaying: boolean) => invoke<void>("player_set_playing", { isPlaying }),
  previous: () => invoke<void>("player_previous"),
  next: () => invoke<void>("player_next"),
  shuffle: () => invoke<void>("player_toggle_shuffle"),
  repeat: () => invoke<void>("player_toggle_repeat"),
  seek: (positionMs: number) => invoke<void>("player_seek", { positionMs }),
  volume: (volume: number) => invoke<void>("player_set_volume", { volume }),
  equalizer: (bands: number[], enabled: boolean) => invoke<void>("player_set_equalizer_bands", { bands, enabled }),
  autoplay: (enabled: boolean) => invoke<void>("player_set_autoplay", { enabled }),
  sleepTimer: (durationMinutes: number | null, atTrackEnd: boolean) => invoke<void>("player_set_sleep_timer", { durationMinutes, atTrackEnd }),
  queueAdd: (trackId: number) => invoke<void>("player_queue_add", { trackId }),
  queueMove: (fromIndex: number, toIndex: number) => invoke<void>("player_queue_move", { fromIndex, toIndex }),
  queueRemove: (index: number) => invoke<void>("player_queue_remove", { index }),
};
