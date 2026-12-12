import { Check, ChevronLeft, Download, Heart, LoaderCircle, MoreHorizontal, Music2, Pause, Play } from "lucide-react";
import type { MouseEvent } from "react";
import type { Track, YoutubeDownload } from "../../lib/api";
import { normalizeText } from "../../lib/catalogue-downloads";
import type { SharedPlaylist, SharedSong } from "../../lib/backend";
import { Cover } from "../Artwork";

export type SharedPreviewState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "song"; song: SharedSong }
  | { status: "playlist"; playlist: SharedPlaylist };

export type SharedSongItem = { title: string; artist: string };

function localTrackFor(song: SharedSongItem, tracks: Track[]) {
  const title = normalizeText(song.title);
  const artist = normalizeText(song.artist);
  const artistIsUnknown = !artist || ["unknown", "unknown artist", "n a", "null", "undefined"].includes(artist);
  return tracks.find((track) => normalizeText(track.title) === title && (artistIsUnknown || normalizeText(track.artist) === artist));
}

function queuedDownloadFor(song: SharedSongItem, downloads: YoutubeDownload[]) {
  const title = normalizeText(song.title);
  return downloads.find((download) => normalizeText(download.title) === title && !["failed", "cancelled"].includes(download.status));
}

function RowAction({ song, tracks, downloads, busy, favorite, onFavorite, onMenu, onDownload }: {
  song: SharedSongItem;
  tracks: Track[];
  downloads: YoutubeDownload[];
  busy: boolean;
  favorite: boolean;
  onFavorite: (trackId: number) => void;
  onMenu: (track: Track, event: MouseEvent<HTMLButtonElement>) => void;
  onDownload: (song: SharedSongItem) => void;
}) {
  const local = localTrackFor(song, tracks);
  const queued = queuedDownloadFor(song, downloads);
  if (local) {
    return <span className="track-actions" role="cell">
      <button className={`row-action favorite-action ${favorite ? "selected" : ""}`} aria-label={favorite ? "Remove from favorites" : "Add to favorites"} onClick={() => onFavorite(local.id)}><Heart size={15} fill={favorite ? "currentColor" : "none"} /></button>
      <span className="track-duration">{durationLabel(local.durationMs)}</span>
      <button className="row-action menu-trigger" aria-label={`Actions for ${song.title}`} onClick={(event) => onMenu(local, event)}><MoreHorizontal size={17} /></button>
    </span>;
  }
  if (queued?.status === "completed") return <span className="shared-page-download-state"><Check size={15} /> On device</span>;
  if (queued) return <span className="shared-page-download-state"><LoaderCircle size={15} className="shared-page-spinner" /> In Downloads</span>;
  return <span className="track-actions" role="cell">
    <span className="track-duration" />
    <button className="row-action shared-page-download" disabled={busy} aria-label={`Download ${song.title}`} title={`Download ${song.title}`} onClick={() => onDownload(song)}><Download size={16} /></button>
  </span>;
}

function durationLabel(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function SharedLinkPreview({ state, tracks, downloads, busy, currentTrackId, isPlaying, isAndroid, favorites, onBack, onPlay, onPlaySongs, onFavorite, onMenu, onDownload, onDownloadMissing }: {
  state: SharedPreviewState;
  tracks: Track[];
  downloads: YoutubeDownload[];
  busy: boolean;
  currentTrackId: number | null;
  isPlaying: boolean;
  isAndroid: boolean;
  favorites: Set<number>;
  onBack: () => void;
  onPlay: (track: Track) => void;
  onPlaySongs: (tracks: Track[]) => void;
  onFavorite: (trackId: number) => void;
  onMenu: (track: Track, event: MouseEvent<HTMLButtonElement>) => void;
  onDownload: (song: SharedSongItem) => void;
  onDownloadMissing: (title: string, songs: SharedSongItem[]) => void;
}) {
  const song = state.status === "song" ? state.song : null;
  const playlist = state.status === "playlist" ? state.playlist : null;
  const songs: SharedSongItem[] = song ? [song] : playlist?.songs ?? [];
  const localTracks = songs.flatMap((item) => {
    const track = localTrackFor(item, tracks);
    return track ? [track] : [];
  });
  const missingCount = songs.filter((item) => !localTrackFor(item, tracks) && !queuedDownloadFor(item, downloads)).length;
  const heading = song?.title ?? playlist?.title ?? (state.status === "error" ? "Link unavailable" : "Opening shared music…");
  const artKeys = songs.flatMap((item) => {
    const track = localTrackFor(item, tracks);
    return track?.artworkKey ? [track.artworkKey] : [];
  });
  const totalDuration = localTracks.reduce((sum, track) => sum + track.durationMs, 0);
  const subtitle = songs.length === 1
    ? `1 Song${localTracks[0]?.durationMs ? ` · ${durationLabel(localTracks[0].durationMs)}` : ""}`
    : `${songs.length} Songs${totalDuration ? ` · ${durationLabel(totalDuration)}` : ""}`;

  return <div className="shared-library-page">
    {isAndroid && <button className="mobile-detail-back shared-page-back" aria-label="Back" onClick={onBack}><ChevronLeft size={24} /></button>}
    {state.status === "loading" ? (
      <div className="shared-page-status" role="status"><LoaderCircle className="shared-page-spinner" size={24} /><span>Opening shared music…</span></div>
    ) : state.status === "error" ? (
      <div className="shared-page-status"><h1>{heading}</h1><p>{state.message}</p><button className="text-action" onClick={onBack}>Back to your library</button></div>
    ) : (
      <>
        <div className="collection-heading detail-heading shared-collection-heading">
          <div className="heading-foreground">
            <Cover className="heading-cover" keys={artKeys} icon={<Music2 size={40} />} />
            <div className="heading-copy">
              <h1>{heading}</h1>
              <p>{subtitle}</p>
            </div>
            <div className="play-actions">
              <button className="primary-play" aria-label={`Play ${song ? "song" : "playlist"}`} disabled={!localTracks.length} onClick={() => {
                if (song && localTracks[0]) onPlay(localTracks[0]);
                else onPlaySongs(localTracks);
              }}><Play size={20} fill="currentColor" /></button>
              {playlist && missingCount > 0 && <button className="round-button" aria-label={`Download ${missingCount} missing songs`} title={`Download ${missingCount} missing songs`} disabled={busy} onClick={() => onDownloadMissing(playlist.title, songs)}><Download size={19} /></button>}
            </div>
          </div>
        </div>

        {playlist?.description && <p className="shared-page-description">{playlist.description}</p>}
        <div className="track-table shared-page-track-table" role="table" aria-label={song ? "Shared song" : "Shared playlist songs"}>
          <div className="table-head" role="row"><span role="columnheader">#</span><span role="columnheader">Title</span><span role="columnheader">Album</span><span role="columnheader">Artist</span><span role="columnheader">Actions</span></div>
          <div className="track-list shared-page-track-list" role="rowgroup">
            {songs.map((item, index) => {
              const local = localTrackFor(item, tracks);
              const active = local?.id === currentTrackId;
              return <div className={`track-row ${active ? "playing" : ""}`} role="row" key={`${item.title}-${index}`}>
                <button className="track-number" aria-label={`${active && isPlaying ? "Pause" : "Play"} ${item.title}`} disabled={!local} onClick={() => { if (local) onPlay(local); }}>
                  {active && isPlaying ? <Pause className="row-play" size={15} fill="currentColor" /> : <span className="row-index">{index + 1}</span>}
                  <Play className="row-play" size={15} fill="currentColor" />
                </button>
                <div className="track-title-cell" role="cell">
                  <Cover className="row-cover" keys={local?.artworkKey ? [local.artworkKey] : []} />
                  <button className="track-name" disabled={!local} onClick={() => { if (local) onPlay(local); }}><strong>{item.title}</strong><small>{item.artist}</small></button>
                </div>
                <span className="track-album" role="cell">{local?.album ?? ""}</span>
                <span className="track-artist-cell" role="cell">{item.artist}</span>
                <RowAction song={item} tracks={tracks} downloads={downloads} busy={busy} favorite={local ? favorites.has(local.id) : false} onFavorite={onFavorite} onMenu={onMenu} onDownload={onDownload} />
              </div>;
            })}
          </div>
        </div>
      </>
    )}
  </div>;
}
