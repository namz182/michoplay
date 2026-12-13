import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import { ArrowLeft, Check, Disc3, Download, LoaderCircle, MoreHorizontal, Play, Radio, Search, UserRound, X } from "lucide-react";
import { api } from "../../lib/api";
import type { Track, YoutubeDownload, YoutubeSearchResult } from "../../lib/api";
import type { Playlist } from "../../app/types";
import { createLibraryTrackMatcher, matchYoutubeSong, normalizeText, songQuery } from "../../lib/catalogue-downloads";
import { discovery } from "../../lib/discovery";
import type { ArtistSuggestion, DiscoveryResults, DiscoveryTrack, Exploration } from "../../lib/discovery-contract";
import { DiscoverCategories, discoverCategories } from "./categories";
import { DiscoveryArtistGrid, DiscoveryShelf, YouMightLikeShelf } from "./DiscoveryShelf";
import "./discover.css";

type View = { kind: "search" } | { kind: "browse" } | { kind: "category"; title: string; query: string } | { kind: "artists"; seedArtist: string } | { kind: "radio-resolve"; track: Track } | { kind: Exploration; track: DiscoveryTrack };
type Snapshot = { view: View; query: string; genre: string; results: DiscoveryResults | null; artistResults: ArtistSuggestion[] | null; scrollTop: number };
type RowState = { pending?: boolean; message?: string; url?: string };
type Props = {
  active: boolean;
  onBack: () => void;
  backRef: RefObject<(() => boolean) | null>;
  forwardRef: RefObject<(() => boolean) | null>;
  onNavigationChange: (state: { canGoBack: boolean; canGoForward: boolean }) => void;
  onPlayLibraryTrack: (track: Track) => void;
  onFavoriteTrack: (trackId: number, discovery: DiscoveryTrack) => void;
  onAddToPlaylist: (playlist: Playlist, localTrack: Track, discovery: DiscoveryTrack) => void;
  onPlaySpotify: (url: string) => void;
  playlists: Playlist[];
  favoriteTrackIds: number[];
  libraryTracks: Track[];
  downloads: YoutubeDownload[];
  onQueue: (candidate: YoutubeSearchResult) => Promise<boolean>;
  onDownloadControl: (id: string, action: "resume") => void;
  initialQuery?: string;
  initialTrack?: DiscoveryTrack | null;
  initialLocalTrack?: Track | null;
  listeningArtists?: string[];
  artistSeeds?: { name: string; playCount: number }[];
  seedArtistOverride?: string;
  browseRequest?: number;
  searchRequest?: number;
};
const genres = ["All", "Afrobeats", "Zamrock", "R&B", "Hip-hop", "Gospel", "Pop"];
const trackKey = (track: DiscoveryTrack) => track.id || `${track.name}\0${track.artist}`;
const songMetadata = (track: DiscoveryTrack) => ({ title: track.name, artist: track.artist, durationSeconds: track.duration_ms > 0 ? track.duration_ms / 1000 : null });
const signature = (view: View, query: string, genre: string) => view.kind === "search" ? `search:${query.trim()}:${genre}` : view.kind === "browse" ? "browse" : view.kind === "category" ? `category:${view.query}` : view.kind === "artists" ? `artists:${view.seedArtist}` : view.kind === "radio-resolve" ? `radio-resolve:${view.track.id}` : `${view.kind}:${view.track.id}`;
const isExploration = (view: View): view is Extract<View, { kind: Exploration }> => view.kind === "radio" || view.kind === "artist" || view.kind === "album";
const needsDiscoveryResults = (view: View, query: string) => view.kind === "category" || view.kind === "artists" || view.kind === "radio-resolve" || isExploration(view) || (view.kind === "search" && Boolean(query.trim()));

function Artwork({ track, onPlay, localArtworkKey }: { track: DiscoveryTrack; onPlay?: () => void; localArtworkKey?: string | null }) {
  const [failed, setFailed] = useState(false);
  const [localArtwork, setLocalArtwork] = useState<string | null>(null);
  useEffect(() => {
    setFailed(false);
    setLocalArtwork(null);
    if (localArtworkKey) void api.artwork(localArtworkKey).then(setLocalArtwork).catch(() => setLocalArtwork(null));
  }, [track.artwork, localArtworkKey]);
  const image = localArtworkKey ? localArtwork : track.artwork;
  return <span className="discover-artwork">{image && !failed
    ? <img src={image} alt="" loading="lazy" decoding="async" referrerPolicy={localArtworkKey ? undefined : "no-referrer"} onError={() => setFailed(true)} />
    : <Disc3 size={26} />}{onPlay && <button type="button" className="discover-artwork-play" aria-label={`Play ${track.name} from your library`} title="Play from library" onClick={onPlay}><Play size={15} fill="currentColor" /></button>}</span>;
}

function DiscoverContent({ active, onBack, backRef, forwardRef, onNavigationChange, onPlayLibraryTrack, onFavoriteTrack, onAddToPlaylist, onPlaySpotify, playlists, favoriteTrackIds, libraryTracks, downloads, onQueue, onDownloadControl, initialQuery = "", initialTrack, initialLocalTrack, listeningArtists = [], artistSeeds = [], seedArtistOverride = "", browseRequest = 0, searchRequest = 0 }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [genre, setGenre] = useState("");
  const [view, setView] = useState<View>({ kind: "browse" });
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [forwardHistory, setForwardHistory] = useState<Snapshot[]>([]);
  const [results, setResults] = useState<DiscoveryResults | null>(null);
  const [artistResults, setArtistResults] = useState<ArtistSuggestion[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [menu, setMenu] = useState<string | null>(null);
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const pageRef = useRef<HTMLElement>(null);
  const restoreScroll = useRef(0);
  const request = useRef<AbortController | null>(null);
  const fulfilled = useRef<string | null>(null);
  const pendingDownloads = useRef(new Set<string>());
  const claimedUrls = useRef(new Set<string>());
  const findLibraryTrack = useMemo(() => createLibraryTrackMatcher(libraryTracks), [libraryTracks]);
  const inLibrary = useMemo(() => (song: ReturnType<typeof songMetadata>) => Boolean(findLibraryTrack(song)), [findLibraryTrack]);
  const findDiscoveryLibraryTrack = useMemo(() => (track: DiscoveryTrack) => findLibraryTrack(songMetadata(track)), [findLibraryTrack]);
  const downloadsByUrl = useMemo(() => new Map(downloads.map((job) => [job.url, job])), [downloads]);
  const latest = useRef({ inLibrary, downloads });
  useLayoutEffect(() => { latest.current = { inLibrary, downloads }; });
  const viewKey = signature(view, query, genre);
  const localArtists = useMemo(() => {
    const byName = new Map<string, { name: string; artworkKey: string | null }>();
    for (const track of libraryTracks) {
      if (!track.artist.trim() || /^(unknown(?: artist)?|n\/a|none|null|-)$/i.test(track.artist.trim())) continue;
      const key = track.artist.toLocaleLowerCase();
      if (!byName.has(key)) byName.set(key, { name: track.artist, artworkKey: track.artworkKey });
    }
    const recent: { name: string; artworkKey: string | null }[] = [];
    for (const name of listeningArtists) {
      const artist = byName.get(name.toLocaleLowerCase());
      if (artist) recent.push(artist);
    }
    const ordered = [...recent, ...[...byName].filter(([key]) => !listeningArtists.some((name) => name.toLocaleLowerCase() === key)).map(([, artist]) => artist)];
    return ordered.slice(0, 12);
  }, [libraryTracks, listeningArtists]);
  const localArtistKeys = new Set(localArtists.map((artist) => artist.name.toLocaleLowerCase()));
  const relatedArtists = [...new Set(listeningArtists.filter((artist) => localArtistKeys.has(artist.toLocaleLowerCase())))].slice(0, 2);
  if (!relatedArtists.length) relatedArtists.push(...localArtists.slice(0, 2).map((artist) => artist.name));
  const relatedArtistSeeds = artistSeeds.filter((seed) => localArtistKeys.has(seed.name.toLocaleLowerCase()));
  const validSeedOverride = localArtistKeys.has(seedArtistOverride.toLocaleLowerCase()) ? seedArtistOverride : "";
  const artistSeedOptions = validSeedOverride
    ? [{ name: validSeedOverride, playCount: Number.MAX_SAFE_INTEGER }]
    : relatedArtistSeeds.length ? relatedArtistSeeds : localArtists.map(({ name }) => ({ name, playCount: 0 }));

  function snapshotCurrent(): Snapshot {
    return { view, query, genre, results, artistResults, scrollTop: pageRef.current?.closest<HTMLElement>(".content-scroll")?.scrollTop ?? 0 };
  }
  function restoreSnapshot(snapshot: Snapshot) {
    request.current?.abort();
    fulfilled.current = snapshot.results || snapshot.artistResults ? signature(snapshot.view, snapshot.query, snapshot.genre) : null;
    restoreScroll.current = snapshot.scrollTop;
    setQuery(snapshot.query); setGenre(snapshot.genre);
    setView(snapshot.view); setResults(snapshot.results); setArtistResults(snapshot.artistResults);
    setError(""); setLoading(!snapshot.results && !snapshot.artistResults && needsDiscoveryResults(snapshot.view, snapshot.query)); setMenu(null);
  }
  function back() {
    if (menu) { setMenu(null); return true; }
    const previous = history.at(-1);
    if (!previous) return false;
    const current = snapshotCurrent();
    setForwardHistory((entries) => [...entries, current]);
    setHistory((current) => current.slice(0, -1));
    restoreSnapshot(previous);
    return true;
  }
  function forward() {
    const next = forwardHistory.at(-1);
    if (!next) return false;
    const current = snapshotCurrent();
    setHistory((entries) => [...entries, current]);
    setForwardHistory((current) => current.slice(0, -1));
    restoreSnapshot(next);
    return true;
  }
  useLayoutEffect(() => {
    backRef.current = active ? back : null;
    return () => { backRef.current = null; };
  });
  useLayoutEffect(() => {
    forwardRef.current = active ? forward : null;
    return () => { forwardRef.current = null; };
  });
  useEffect(() => {
    onNavigationChange({ canGoBack: active && (history.length > 0 || Boolean(menu)), canGoForward: active && forwardHistory.length > 0 });
  }, [active, forwardHistory.length, history.length, menu, onNavigationChange]);
  useLayoutEffect(() => {
    if (!active) return;
    const root = pageRef.current?.closest<HTMLElement>(".content-scroll");
    if (root) root.scrollTop = restoreScroll.current;
  }, [active, viewKey, loading]);

  useEffect(() => {
    if (!browseRequest) return;
    request.current?.abort();
    restoreScroll.current = 0;
    setQuery(""); setGenre(""); setView({ kind: "browse" });
    setResults(null); setArtistResults(null); setHistory([]); setForwardHistory([]); setError(""); setMenu(null);
    fulfilled.current = null;
  }, [browseRequest]);

  useLayoutEffect(() => {
    if (!searchRequest) return;
    request.current?.abort();
    const category = discoverCategories.find((item) => item.query === initialQuery);
    const initialView: View = initialTrack
      ? { kind: "radio", track: initialTrack }
      : initialLocalTrack
        ? { kind: "radio-resolve", track: initialLocalTrack }
        : category
          ? { kind: "category", title: category.title, query: category.query }
          : { kind: "search" };
    restoreScroll.current = 0;
    setQuery(category || initialTrack || initialLocalTrack ? "" : initialQuery); setGenre("");
    setView(initialView);
    setResults(null); setArtistResults(null); setLoading(Boolean(initialTrack || initialLocalTrack || category || initialQuery.trim())); setHistory([]); setForwardHistory([]);
    setError(""); setMenu(null); fulfilled.current = null;
  }, [initialQuery, initialLocalTrack, initialTrack, searchRequest]);

  useEffect(() => {
    if (!active || fulfilled.current === viewKey) return;
    if (view.kind === "browse" || (view.kind === "search" && !query.trim())) {
      setResults(null); setArtistResults(null); setLoading(false); setError("");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setLoading(true); setError("");
    const timer = window.setTimeout(() => {
      const resolveQuery = view.kind === "radio-resolve" ? `${view.track.title} ${view.track.artist}`.trim() : "";
      const operation = view.kind === "artists"
        ? discovery.relatedArtists(view.seedArtist, controller.signal, 20)
        : view.kind === "radio-resolve"
          ? discovery.search(resolveQuery, "", controller.signal)
        : isExploration(view)
          ? discovery.explore(view.kind, view.track.id, controller.signal)
          : discovery.search(view.kind === "category" ? view.query : query.trim(), view.kind === "category" ? "" : genre, controller.signal);
      let keepLoading = false;
      void operation.then((response) => {
        if (controller.signal.aborted) return;
        if (Array.isArray(response)) { fulfilled.current = viewKey; setArtistResults(response); }
        else if (view.kind === "radio-resolve") {
          const wantedTitle = normalizeText(view.track.title);
          const wantedArtist = normalizeText(view.track.artist);
          const match = response.tracks.find((candidate) => candidate.id && normalizeText(candidate.name) === wantedTitle && normalizeText(candidate.artist) === wantedArtist);
          if (match) {
            keepLoading = true;
            setView({ kind: "radio", track: match });
            setResults(null); setArtistResults(null); setError(""); setLoading(true);
            fulfilled.current = null;
          } else {
            const searchView: View = { kind: "search" };
            setView(searchView); setQuery(resolveQuery); setGenre("");
            setResults(response); setArtistResults(null); setError("");
            fulfilled.current = signature(searchView, resolveQuery, "");
          }
        } else {
          fulfilled.current = viewKey;
          setResults(response);
        }
      }).catch((reason: unknown) => {
        if (!controller.signal.aborted && view.kind === "radio-resolve") {
          const fallbackQuery = `${view.track.title} ${view.track.artist}`.trim();
          setQuery(fallbackQuery); setGenre(""); setView({ kind: "search" });
          setResults(null); setArtistResults(null); setLoading(true); setError("");
          fulfilled.current = null;
        } else if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Discovery is unavailable. Try again.");
      }).finally(() => {
        if (!controller.signal.aborted && !keepLoading) setLoading(false);
      });
    }, view.kind === "search" ? 350 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [active, viewKey, retry]);

  useEffect(() => {
    if (!menu) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setMenu(null); };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [menu]);
  useEffect(() => {
    if (!menu) return;
    const closeAway = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && !target.closest(".discover-actions")) setMenu(null);
    };
    document.addEventListener("pointerdown", closeAway);
    return () => document.removeEventListener("pointerdown", closeAway);
  }, [menu]);

  function search(value: string, nextGenre = genre) {
    const nextView: View = value.trim() ? { kind: "search" } : { kind: "browse" };
    if (nextView.kind !== view.kind) {
      const current = snapshotCurrent();
      setHistory((entries) => [...entries.slice(-19), current]);
      setForwardHistory([]);
    }
    request.current?.abort(); restoreScroll.current = 0;
    setQuery(value); setGenre(nextGenre); setView(nextView);
    setResults(null); setArtistResults(null); setLoading(false); setMenu(null); setError(""); fulfilled.current = null;
  }
  function open(next: View) {
    request.current?.abort();
    const current = snapshotCurrent();
    setHistory((entries) => [...entries.slice(-19), current]);
    setForwardHistory([]);
    restoreScroll.current = 0;
    if (next.kind === "category") { setQuery(""); setGenre(""); }
    setView(next); setResults(null); setArtistResults(null); setLoading(needsDiscoveryResults(next, next.kind === "search" ? query : "")); setError(""); setMenu(null); fulfilled.current = null;
  }
  async function download(track: DiscoveryTrack) {
    const key = trackKey(track);
    if (pendingDownloads.current.has(key)) return;
    pendingDownloads.current.add(key);
    setRows((current) => ({ ...current, [key]: { ...current[key], pending: true, message: undefined } }));
    let claimed: string | null = null;
    try {
      const metadata = songMetadata(track);
      if (latest.current.inLibrary(metadata)) return;
      const found = await api.youtubeSearch(songQuery(metadata), 10, 0, false, false);
      const candidate = matchYoutubeSong(metadata, found);
      if (!candidate) throw new Error("No confident match found. Try again later.");
      setRows((current) => ({ ...current, [key]: { pending: true, url: candidate.url } }));
      if (latest.current.downloads.some((job) => job.url === candidate.url && !["failed", "cancelled"].includes(job.status))) return;
      if (claimedUrls.current.has(candidate.url)) throw new Error("This match is already being added to Downloads.");
      claimed = candidate.url; claimedUrls.current.add(claimed);
      if (!await onQueue({ ...candidate, title: track.name, artist: track.artist })) throw new Error("Could not add this song to Downloads. Try again.");
    } catch (reason) {
      const message = reason instanceof Error && /^(No confident|This match|Could not add)/.test(reason.message)
        ? reason.message : "Could not find a download source. Check your connection and try again.";
      setRows((current) => ({ ...current, [key]: { ...current[key], message } }));
    } finally {
      if (claimed) claimedUrls.current.delete(claimed);
      pendingDownloads.current.delete(key);
      setRows((current) => ({ ...current, [key]: { ...current[key], pending: false } }));
    }
  }

  if (!active) return null;
  const detail = isExploration(view) ? view : null;
  const title = detail ? detail.kind === "radio" ? `${detail.track.name} Radio` : detail.kind === "artist" ? detail.track.artist : detail.track.album || "Album" : view.kind === "radio-resolve" ? `${view.track.title} Radio` : view.kind === "category" ? view.title : view.kind === "artists" ? "You might like" : "Discover";
  const showResults = view.kind !== "browse" && (view.kind !== "search" || Boolean(query.trim()));
  return <section ref={pageRef} className="discover-page" aria-label="Discover music">
    <nav className="discover-navigation" aria-label="Discovery navigation">
      <button className="discover-back" aria-label={history.length ? "Back to previous page" : "Back"} onClick={() => { if (!back()) onBack(); }}><ArrowLeft size={20} /></button>
      <button className="discover-text-button" onClick={() => { if (view.kind !== "browse") open({ kind: "browse" }); }}>Browse all</button>
    </nav>
    {(detail || view.kind === "radio-resolve" || view.kind === "category" || view.kind === "artists") && <header className="discover-compact-heading">
      <h1>{title}</h1>
      {view.kind === "artists" ? <p>More artists related to {view.seedArtist}</p> : results && <p>{results.total} Songs · {Math.round(results.tracks.reduce((sum, track) => sum + track.duration_ms, 0) / 60000)} min</p>}
    </header>}
    {!detail && view.kind !== "radio-resolve" && view.kind !== "category" && view.kind !== "artists" && <><form className="discover-search" role="search" onSubmit={(event) => { event.preventDefault(); search(query); }}>
      <Search size={21} aria-hidden="true" />
      <input aria-label="Search music catalogue" placeholder="Songs, artists, or something new" value={query} maxLength={200} onChange={(event) => search(event.target.value)} autoComplete="off" />
      {query && <button type="button" className="discover-clear" aria-label="Clear search" onClick={() => search("")}><X size={18} /></button>}
    </form>{view.kind === "search" && <div className="discover-genres" aria-label="Genre keywords">{genres.map((value) => <button key={value} type="button" aria-pressed={(genre || "All") === value} onClick={() => search(query, value === "All" ? "" : value)}>{value}</button>)}</div>}</>}
    {!showResults ? <section className="discover-browse" aria-label="Browse all music">
      <DiscoverCategories onChoose={(keyword) => { const category = discoverCategories.find((item) => item.query === keyword)!; open({ kind: "category", title: category.title, query: keyword }); }} />
      <div className="discover-content-shelves">
        <DiscoveryShelf title="New releases" query="new music" libraryTrackFor={findDiscoveryLibraryTrack} onPlayLibraryTrack={onPlayLibraryTrack} onOpen={(track) => open({ kind: "radio", track })} onShowMore={() => open({ kind: "category", title: "New releases", query: "new music" })} />
        {artistSeedOptions.length > 0 && <YouMightLikeShelf seedArtists={artistSeedOptions} seedArtistOverride={validSeedOverride} onChoose={(artist) => open({ kind: "category", title: artist.name, query: artist.name })} onShowMore={(seedArtist) => open({ kind: "artists", seedArtist })} />}
        {relatedArtists.map((artist) => {
          const title = `${listeningArtists.includes(artist) ? "Because you listen to" : "Songs from"} ${artist}`;
          const query = `${artist} new songs`;
          return <DiscoveryShelf key={artist} title={title} query={query} libraryTrackFor={findDiscoveryLibraryTrack} onPlayLibraryTrack={onPlayLibraryTrack} onOpen={(track) => open({ kind: "radio", track })} onShowMore={() => open({ kind: "category", title, query })} />;
        })}
      </div>
    </section>
      : <div className="discover-results" aria-busy={loading}>
        <div className="discover-results-heading"><div><h2 className="discover-results-title-desktop">{view.kind === "search" ? "Search results" : view.kind === "artists" ? "Artists" : "Songs"}</h2><h2 className="discover-results-title-mobile">{view.kind === "search" ? "Search results" : title}</h2>{view.kind === "search" && <p>{results ? `${results.total} songs` : "Searching the catalogue"}</p>}</div></div>
        {loading ? view.kind === "artists" ? <DiscoveryArtistGrid artists={[]} loading onChoose={(artist) => open({ kind: "category", title: artist.name, query: artist.name })} /> : <div className="discover-loading" role="status" aria-label="Loading songs"><div className="discover-skeleton-list">{Array.from({ length: 7 }, (_, index) => <div className="discover-skeleton-row" key={index}><i /><span><b /><b /></span><i /><i /></div>)}</div></div>
          : error ? <div className="discover-notice" role="alert"><p>{error}</p><button onClick={() => { fulfilled.current = null; setRetry((n) => n + 1); }}>Try again</button></div>
          : view.kind === "artists" ? artistResults?.length ? <DiscoveryArtistGrid artists={artistResults} loading={false} onChoose={(artist) => open({ kind: "category", title: artist.name, query: artist.name })} /> : <div className="discover-notice"><h3>No more artists found</h3><p>Try listening to more music to get fresh suggestions.</p></div>
          : results?.tracks.length === 0 ? <div className="discover-notice"><Search size={28} /><h3>No songs found</h3><p>Try another title or artist, or choose All to remove the genre keyword.</p></div>
          : <ul className="discover-track-list">{results?.tracks.map((track) => {
            const key = trackKey(track); const row = rows[key]; const localTrack = findLibraryTrack(songMetadata(track)); const saved = Boolean(localTrack);
            const job = row?.url ? downloadsByUrl.get(row.url) : undefined;
            const complete = saved || job?.status === "completed";
            const working = job?.status === "queued" || job?.status === "downloading";
            const resumable = job?.status === "paused" || job?.status === "failed";
            const status = complete ? (saved ? "In library" : "Downloaded") : row?.pending ? "Finding…" : resumable ? (job?.status === "paused" ? "Resume" : "Retry") : working ? (job?.percent != null ? `${Math.round(job.percent)}%` : "Queued") : "Download";
            return <li className="discover-track" key={key}>
              <Artwork track={track} localArtworkKey={localTrack?.artworkKey} onPlay={localTrack ? () => onPlayLibraryTrack(localTrack) : undefined} />
              <button className="discover-track-copy" disabled={!track.id} aria-label={`Open ${track.name} radio`} onClick={() => open({ kind: "radio", track })}><strong>{track.name}{track.explicit && <span className="discover-explicit" aria-label="Explicit">E</span>}</strong><span>{track.artist}</span></button>
              <span className="discover-duration">{track.duration_ms > 0 ? `${Math.floor(track.duration_ms / 60000)}:${String(Math.floor(track.duration_ms / 1000) % 60).padStart(2, "0")}` : "—"}</span>
              <button className={`discover-download${complete ? " is-complete" : ""}`} disabled={complete || row?.pending || working} aria-label={`${status}: ${track.name}`} title={status} onClick={() => resumable && job ? onDownloadControl(job.id, "resume") : void download(track)}>{row?.pending ? <LoaderCircle className="discover-spinner" size={16} /> : complete ? <Check size={16} /> : <Download size={16} />}<span>{status}</span></button>
              <div className="discover-actions"><button className="discover-more" aria-label={`Explore ${track.name}`} aria-expanded={menu === key} disabled={!track.id} onClick={() => setMenu(menu === key ? null : key)}><MoreHorizontal size={21} /></button>
                {menu === key && <div className="discover-action-menu" aria-label={`Actions for ${track.name}`}>
                  {localTrack ? <>
                    <button onClick={() => { onFavoriteTrack(localTrack.id, track); setMenu(null); }}>{favoriteTrackIds.includes(localTrack.id) ? "Remove from Liked Songs" : "Add to Liked Songs"}</button>
                    {playlists.map((playlist) => <button key={playlist.id} onClick={() => { onAddToPlaylist(playlist, localTrack, track); setMenu(null); }}>Add to {playlist.name}</button>)}
                  </> : <button disabled title="Download this song first to save it in your local library">Download first to save</button>}
                  {track.spotify_url && <button onClick={() => { onPlaySpotify(track.spotify_url!); setMenu(null); }}>Play on Spotify</button>}
                  <button onClick={() => open({ kind: "radio", track })}><Radio size={17} />Song radio</button><button onClick={() => open({ kind: "artist", track })}><UserRound size={17} />Artist top songs</button><button onClick={() => open({ kind: "album", track })}><Disc3 size={17} />View album</button>
                </div>}
              </div>
              {row?.message && <p className="discover-row-message" role="status">{row.message}</p>}
            </li>;
          })}</ul>}
      </div>}
  </section>;
}

const MemoDiscoverContent = memo(DiscoverContent);
/** Keep playback ticks out of catalogue renders while retaining current action handlers. */
export function DiscoverScreen(props: Props) {
  const latest = useRef(props);
  useLayoutEffect(() => { latest.current = props; });
  const actions = useMemo(() => ({
    onBack: () => latest.current.onBack(),
    onQueue: (candidate: YoutubeSearchResult) => latest.current.onQueue(candidate),
    onDownloadControl: (id: string, action: "resume") => latest.current.onDownloadControl(id, action),
    onPlayLibraryTrack: (track: Track) => latest.current.onPlayLibraryTrack(track),
    onFavoriteTrack: (trackId: number, discovery: DiscoveryTrack) => latest.current.onFavoriteTrack(trackId, discovery),
    onAddToPlaylist: (playlist: Playlist, localTrack: Track, discovery: DiscoveryTrack) => latest.current.onAddToPlaylist(playlist, localTrack, discovery),
    onPlaySpotify: (url: string) => latest.current.onPlaySpotify(url),
  }), []);
  return <MemoDiscoverContent {...props} {...actions} />;
}
