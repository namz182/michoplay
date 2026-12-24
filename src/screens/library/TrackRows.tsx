import { LyricsBadge } from "../../components/LyricsBadge";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { Cloud, Clock3, Download, Heart, MoreHorizontal, Pause, Play } from "lucide-react";
import type { PlayerSnapshot, Track, YoutubeDownload } from "../../lib/api";
import { songIdentity } from "../../lib/account-sync";
import { normalizeText } from "../../lib/catalogue-downloads";
import { cleanDownloadMetadata } from "../../lib/downloads";
import { Cover } from "../../app/Artwork";
import { Empty } from "../../components/EmptyState";

export type CloudSongRow = {
  id: string;
  title: string;
  artist: string;
  album?: string | null;
  image_url?: string | null;
  spotify_url?: string | null;
  source_url?: string | null;
};

function time(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

type TrackRowsProps = {
  items: Track[];
  player: Pick<PlayerSnapshot, "currentTrackId" | "isPlaying">;
  favorites: Set<number>;
  compact: boolean;
  rowHeight?: number;
  playCounts?: Map<number, number>;
  showPlayCount?: boolean;
  onPlay: (track: Track) => void;
  onFavorite: (id: number) => void;
  onMenu: (track: Track, event: MouseEvent) => void;
  emptyTitle: string;
  emptyMessage: string;
  emptyAction?: ReactNode;
  cloudSongs?: Map<number, CloudSongRow>;
  downloads?: YoutubeDownload[];
  cloudDownloadBusy?: boolean;
  /** Identity of the song whose download source is still being resolved. */
  cloudDownloadPending?: string | null;
  onDownloadCloudSong?: (song: CloudSongRow) => void;
  onCloudDownloadControl?: (id: string, action: "resume" | "cancel") => void;
};

function TrackRowsContent({ items, player, favorites, compact, rowHeight: rowHeightOverride, playCounts, showPlayCount = false, onPlay, onFavorite, onMenu, emptyTitle, emptyMessage, emptyAction, cloudSongs, downloads = [], cloudDownloadBusy = false, cloudDownloadPending = null, onDownloadCloudSong, onCloudDownloadControl }: TrackRowsProps) {
  const [dismissedPlayControl, setDismissedPlayControl] = useState<number | null>(null);
  const [range, setRange] = useState({ start: 0, end: 80 });
  const listRef = useRef<HTMLDivElement>(null);
  const listTopRef = useRef(0);
  const listZoomRef = useRef(1);
  const viewportRef = useRef(0);
  const rowHeight = rowHeightOverride ?? (compact ? 43 : 54);
  const overscan = rowHeightOverride ? 24 : 12;

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const root = list.closest<HTMLElement>(".content-scroll");
    // Geometry and zoom are read here only. Doing it inside `update` meant every
    // scroll frame forced a style recalc and a layout flush, which is what made
    // scrolling a large library stutter. A resize, a zoom change, or the settle
    // timer re-measures; plain scrolling reuses the cached values.
    const measureListTop = () => {
      const rect = list.getBoundingClientRect();
      const rootRect = root?.getBoundingClientRect();
      const zoom = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--app-zoom")) || 1;
      listZoomRef.current = zoom;
      viewportRef.current = root ? (rootRect?.height ?? 0) / zoom : window.innerHeight;
      const rootTop = rootRect?.top ?? 0;
      listTopRef.current = root ? (rect.top - rootTop) / zoom + root.scrollTop : rect.top / zoom + window.scrollY;
    };
    const update = () => {
      const scrollTop = root?.scrollTop ?? window.scrollY;
      const viewportHeight = viewportRef.current || window.innerHeight;
      const firstVisible = Math.max(0, Math.min(items.length, Math.floor((scrollTop - listTopRef.current) / rowHeight)));
      const lastVisible = Math.max(firstVisible, Math.min(items.length, Math.ceil((scrollTop + viewportHeight - listTopRef.current) / rowHeight)));
      const next = {
        start: Math.max(0, Math.min(items.length, firstVisible - overscan)),
        end: Math.max(0, Math.min(items.length, Math.max(firstVisible, lastVisible) + overscan)),
      };
      setRange((prior) => prior.start === next.start && prior.end === next.end ? prior : next);
    };
    measureListTop();
    update();
    let frame = 0;
    let settleTimer = 0;
    const scheduleUpdate = () => {
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => { measureListTop(); update(); }, 140);
      if (frame) return;
      frame = window.requestAnimationFrame(() => { frame = 0; update(); });
    };
    root?.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("scroll", scheduleUpdate, { passive: true, capture: true });
    window.addEventListener("resize", scheduleUpdate, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => { measureListTop(); scheduleUpdate(); });
    if (root) observer?.observe(root);
    observer?.observe(list);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.clearTimeout(settleTimer);
      root?.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("scroll", scheduleUpdate, true);
      window.removeEventListener("resize", scheduleUpdate);
      observer?.disconnect();
    };
  }, [items, overscan, rowHeight]);

  const windowSize = Math.max(1, range.end - range.start);
  const visibleStart = Math.min(range.start, Math.max(0, items.length - windowSize));
  const visibleEnd = Math.min(items.length, visibleStart + windowSize);
  const visibleItems = items.slice(visibleStart, visibleEnd);

  return <div className="track-table" role="table" aria-label="Songs">
    <div className="table-head" role="row"><span role="columnheader">#</span><span role="columnheader">Title</span><span role="columnheader">Album</span><span role="columnheader">Artist</span><span role="columnheader"><Clock3 size={13} /></span></div>
    {items.length ? <div ref={listRef} className="track-list virtual-track-list" role="rowgroup" style={{ height: items.length * rowHeight, position: "relative" }}>
      {visibleItems.map((track, offset) => {
        const index = visibleStart + offset;
        const cloudSong = cloudSongs?.get(track.id);
        const active = !cloudSong && player.currentTrackId === track.id && player.isPlaying;
        const playCount = playCounts?.get(track.id) ?? 0;
        const playControlDismissed = dismissedPlayControl === track.id;
        const cloudMetadata = cloudSong ? cleanDownloadMetadata(cloudSong.title, cloudSong.artist, true) : null;
        const cloudJobs = cloudMetadata ? downloads.filter((job) =>
          !job.isPlaylist && normalizeText(job.title) === normalizeText(cloudMetadata.title) &&
          (!job.artist || normalizeText(job.artist) === normalizeText(cloudMetadata.artist)),
        ) : [];
        const cloudJob = cloudJobs.find((job) => ["queued", "downloading", "paused"].includes(job.status))
          ?? cloudJobs.find((job) => job.status === "completed")
          ?? cloudJobs.find((job) => job.status === "failed");
        const cloudPending = Boolean(
          cloudSong && cloudDownloadPending === songIdentity(cloudSong),
        );
        const cloudLoading = cloudPending || cloudJob?.status === "queued" || (cloudJob?.status === "downloading" && cloudJob.percent == null);
        const playTrack = () => {
          if (cloudSong) return;
          setDismissedPlayControl(track.id);
          onPlay(track);
        };
        const favorite = favorites.has(track.id);
        return <div role="row" key={track.id} className={`track-row ${!cloudSong && player.currentTrackId === track.id ? "playing" : ""} ${playControlDismissed ? "suppress-row-play" : ""} ${cloudSong ? "cloud-library-row" : ""} ${cloudLoading ? "cloud-row-resolving" : ""}`} style={{ position: "absolute", top: index * rowHeight, left: 0, right: 0, height: rowHeight }} onMouseLeave={() => { if (playControlDismissed) setDismissedPlayControl(null); }} onContextMenu={(event) => onMenu(track, event)}>
          <button className="track-number" aria-label={cloudSong ? `${track.title} is saved in the cloud` : `${active ? "Pause" : "Play"} ${track.title}`} disabled={Boolean(cloudSong)} onClick={playTrack}>
            {active ? <span className="playing-animation" aria-label="Playing"><i /><i /><i /></span> : <span className="row-index">{index + 1}</span>}
            {!cloudSong && (active ? <Pause className="row-play" size={15} fill="currentColor" /> : <Play className="row-play" size={15} fill="currentColor" />)}
          </button>
          <div className="track-title-cell" role="cell">
            {cloudSong?.image_url ? <img className="row-cover cloud-row-cover" src={cloudSong.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <Cover className="row-cover" keys={[track.artworkKey]} />}
            <button className="track-name" disabled={Boolean(cloudSong)} onClick={playTrack}>
              <strong>{track.title}</strong>
              <small>{track.hasLyrics && <LyricsBadge />}{cloudSong && <Cloud className="cloud-row-indicator" size={12} aria-label="Saved in cloud" />}{track.artist}{showPlayCount && playCount > 0 && <span className="track-play-count"> · {playCount} {playCount === 1 ? "play" : "plays"}</span>}</small>
            </button>
          </div>
          <span className="track-album" role="cell">{track.album}</span>
          <span className="track-artist-cell" role="cell">{track.artist}</span>
          <span className="track-actions" role="cell">
            {cloudSong ? <>
              <CloudDownloadAction song={cloudSong} job={cloudJob} busy={cloudDownloadBusy} pending={cloudPending} onDownload={onDownloadCloudSong} onControl={onCloudDownloadControl} />
              <button className="row-action menu-trigger cloud-row-menu" aria-label={`Actions for ${track.title}`} title="Song actions" onClick={(event) => onMenu(track, event)}><MoreHorizontal size={17} /></button>
            </> : <button className={`row-action favorite-action ${favorite ? "selected" : ""}`} aria-label={favorite ? "Remove from favorites" : "Add to favorites"} onClick={() => onFavorite(track.id)}><Heart size={15} fill={favorite ? "currentColor" : "none"} /></button>}
            {!cloudSong && <span className="track-duration">{time(track.durationMs)}</span>}
            {!cloudSong && <button className="row-action menu-trigger" aria-label={`Actions for ${track.title}`} onClick={(event) => onMenu(track, event)}><MoreHorizontal size={17} /></button>}
          </span>
        </div>;
      })}
    </div> : <Empty title={emptyTitle} description={emptyMessage} action={emptyAction} />}
  </div>;
}

function CloudDownloadAction({ song, job, busy, pending, onDownload, onControl }: {
  song: CloudSongRow;
  job?: YoutubeDownload;
  busy: boolean;
  pending?: boolean;
  onDownload?: (song: CloudSongRow) => void;
  onControl?: (id: string, action: "resume" | "cancel") => void;
}) {
  if (pending) return <span className="cloud-row-download-status" role="status" aria-label={`Preparing to download ${song.title}`}>Preparing…</span>;
  if (job?.status === "completed") return <span className="cloud-row-download-status is-complete" role="status" aria-label={`${song.title} downloaded`}>Downloaded</span>;
  if (job?.status === "queued" || job?.status === "downloading") {
    const percent = job.percent == null ? null : Math.round(Math.min(100, Math.max(0, job.percent)));
    return <span className="cloud-row-download-status" role="status" aria-label={`Downloading ${song.title}${percent == null ? "" : ` (${percent}%)`}`}>
      {percent == null ? "Starting…" : `${percent}%`}
    </span>;
  }
  if (job?.status === "paused") return <button className="cloud-row-download-status cloud-row-download-action" aria-label={`Resume ${song.title}`} onClick={() => onControl?.(job.id, "resume")}>Resume</button>;
  if (job?.status === "failed") return <button className="cloud-row-download-status cloud-row-download-action" aria-label={`Retry ${song.title}`} onClick={() => onControl?.(job.id, "resume")}>Retry</button>;
  return <button className="row-action cloud-row-download" aria-label={`Download ${song.title}`} title={`Download ${song.title}`} disabled={busy} onClick={() => onDownload?.(song)}><Download size={15} /></button>;
}

const MemoTrackRows = memo(TrackRowsContent);
export function TrackRows(props: TrackRowsProps) {
  const latest = useRef(props);
  useLayoutEffect(() => { latest.current = props; });
  const player = useMemo(() => ({ currentTrackId: props.player.currentTrackId, isPlaying: props.player.isPlaying }), [props.player.currentTrackId, props.player.isPlaying]);
  const actions = useMemo(() => ({
    onPlay: (...args: Parameters<TrackRowsProps["onPlay"]>) => latest.current.onPlay(...args),
    onFavorite: (...args: Parameters<TrackRowsProps["onFavorite"]>) => latest.current.onFavorite(...args),
    onMenu: (...args: Parameters<TrackRowsProps["onMenu"]>) => latest.current.onMenu(...args),
    onDownloadCloudSong: (...args: Parameters<NonNullable<TrackRowsProps["onDownloadCloudSong"]>>) => latest.current.onDownloadCloudSong?.(...args),
    onCloudDownloadControl: (...args: Parameters<NonNullable<TrackRowsProps["onCloudDownloadControl"]>>) => latest.current.onCloudDownloadControl?.(...args),
  }), []);
  return <MemoTrackRows {...props} {...actions} player={player} />;
}
