import { memo, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Disc3, Music2, Play } from "lucide-react";
import type { Track } from "../../lib/api";
import { discovery } from "../../lib/discovery";
import type { ArtistSuggestion, DiscoveryTrack } from "../../lib/discovery-contract";
import { useHorizontalDragScroll } from "../../components/library/useHorizontalDragScroll";

function ShelfHeading({ title, onShowMore }: { title: string; onShowMore?: () => void }) {
  return <header className="home-art-shelf-heading discovery-shelf-heading">
    <h2>{title}</h2>
    {onShowMore && <div><button className="home-shelf-action home-shelf-view-all" type="button" aria-label={`Show all ${title}`} onClick={onShowMore}>Show all</button></div>}
  </header>;
}

function ScrollableShelfRow({ children, className = "", label }: { children: ReactNode; className?: string; label: string }) {
  const dragScroll = useHorizontalDragScroll();
  return <div
    ref={dragScroll.scrollRef}
    className={`discovery-shelf-row${className ? ` ${className}` : ""}`}
    role="region"
    aria-label={label}
    onPointerDown={dragScroll.onPointerDown}
    onPointerMove={dragScroll.onPointerMove}
    onPointerUp={dragScroll.onPointerUp}
    onPointerCancel={dragScroll.onPointerCancel}
    onClickCapture={dragScroll.onClickCapture}
  >{children}</div>;
}

type Props = { title: string; query: string; active?: boolean; onOpen: (track: DiscoveryTrack) => void; onShowMore?: () => void; libraryTrackFor: (track: DiscoveryTrack) => Track | undefined; onPlayLibraryTrack: (track: Track) => void };
function DiscoveryShelfContent({ title, query, active = true, onOpen, onShowMore, libraryTrackFor, onPlayLibraryTrack }: Props) {
  const [tracks, setTracks] = useState<DiscoveryTrack[]>([]);
  const [loading, setLoading] = useState(Boolean(query));
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!active || !query.trim()) { setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true); setError(false);
    void discovery.search(query, "", controller.signal).then((result) => {
      if (!controller.signal.aborted) setTracks(result.tracks.slice(0, 12));
    }).catch(() => {
      if (!controller.signal.aborted) { setTracks([]); setError(true); }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [active, query]);
  if (!active) return null;
  return <section className="discovery-shelf" aria-label={title} aria-busy={loading}>
    <ShelfHeading title={title} onShowMore={onShowMore} />
    {loading ? <ScrollableShelfRow label={`Loading ${title}`} className="is-loading" >
      {Array.from({ length: 6 }, (_, index) => <div className="discovery-shelf-skeleton" key={index}><i /><b /><b /></div>)}
    </ScrollableShelfRow> : error ? <p className="discovery-shelf-empty">Could not load these songs.</p> : tracks.length ?
      <ScrollableShelfRow label={`${title} songs`}>{tracks.map((track) => {
        const localTrack = libraryTrackFor(track);
        return <article className="discovery-shelf-card" key={track.id || `${track.name}-${track.artist}`}>
          <button type="button" className="discovery-shelf-open" aria-label={`Open ${track.name} radio`} onClick={() => onOpen(track)}>
            <span className="discovery-shelf-cover">{track.artwork ? <img src={track.artwork} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" /> : <Disc3 size={27} />}</span>
            <strong>{track.name}</strong><small>{track.artist}</small>
          </button>
          {localTrack && <button type="button" className="discover-artwork-play is-shelf" aria-label={`Play ${track.name} from your library`} title="Play from library" onClick={() => onPlayLibraryTrack(localTrack)}><Play size={17} fill="currentColor" /></button>}
        </article>;
      })}</ScrollableShelfRow> : <p className="discovery-shelf-empty">No songs to show yet.</p>}
  </section>;
}
export const DiscoveryShelf = memo(DiscoveryShelfContent);

function ArtistArt({ artist }: { artist: ArtistSuggestion }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [artist.artwork]);
  return <span className="you-might-like-cover">
    {artist.artwork && !failed && <img className="you-might-like-blur" src={artist.artwork} alt="" aria-hidden="true" width={140} height={140} loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
    {artist.artwork && !failed ? <img src={artist.artwork} alt="" width={140} height={140} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : <Music2 size={25} />}
  </span>;
}

export function DiscoveryArtistGrid({ artists, loading, onChoose }: {
  artists: ArtistSuggestion[];
  loading: boolean;
  onChoose: (artist: ArtistSuggestion) => void;
}) {
  if (loading) return <div className="discover-artist-grid is-loading" role="status" aria-label="Loading artists">
    {Array.from({ length: 12 }, (_, index) => <div className="discover-artist-skeleton" key={index}><i /><b /><b /></div>)}
  </div>;
  return <div className="discover-artist-grid" aria-label="Suggested artists">
    {artists.map((artist) => <button className="discover-artist-card" key={artist.id} onClick={() => onChoose(artist)}>
      <ArtistArt artist={artist} /><strong>{artist.name}</strong><small>Artist</small>
    </button>)}
  </div>;
}

function pickSeedArtist(seeds: { name: string; playCount: number }[], override: string) {
  if (override.trim()) return override.trim();
  const candidates = seeds.slice(0, 5).filter((seed) => seed.name.trim());
  if (!candidates.length) return "";
  // Compress large play-count gaps so the most-played artist stays favored without winning every pick.
  const weights = candidates.map(({ playCount }) => Math.sqrt(Math.log2(Math.max(0, playCount) + 2)));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let roll = Math.random() * total;
  for (let index = 0; index < candidates.length; index += 1) {
    roll -= weights[index];
    if (roll < 0) return candidates[index].name;
  }
  return candidates.at(-1)!.name;
}

export function YouMightLikeShelf({ seedArtists, seedArtistOverride = "", onChoose, onShowMore, active = true, compact = false }: {
  seedArtists: { name: string; playCount: number }[];
  seedArtistOverride?: string;
  onChoose: (artist: ArtistSuggestion) => void;
  onShowMore: (seedArtist: string) => void;
  active?: boolean;
  compact?: boolean;
}) {
  const seedArtist = useMemo(() => pickSeedArtist(seedArtists, seedArtistOverride), [seedArtists, seedArtistOverride]);
  const [artists, setArtists] = useState<ArtistSuggestion[]>([]);
  const [loading, setLoading] = useState(Boolean(seedArtist));
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!active || !seedArtist.trim()) { setLoading(false); setArtists([]); return; }
    const controller = new AbortController();
    setLoading(true); setError(false);
    void discovery.relatedArtists(seedArtist, controller.signal, 8).then((results) => {
      if (!controller.signal.aborted) setArtists(results);
    }).catch(() => {
      if (!controller.signal.aborted) { setArtists([]); setError(true); }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [active, seedArtist]);
  if (!active || !seedArtist.trim()) return null;
  const className = `discovery-shelf you-might-like-shelf${compact ? " is-compact" : ""}`;
  const showMore = !loading && !error && artists.length >= 8 ? () => onShowMore(seedArtist) : undefined;
  return <section className={className} aria-label="You might like" aria-busy={loading}>
    <ShelfHeading title="You might like" onShowMore={showMore} />
    {loading ? <ScrollableShelfRow label="Loading artist suggestions" className="you-might-like-row is-loading">
      {Array.from({ length: compact ? 6 : 8 }, (_, index) => <div className="discovery-shelf-skeleton you-might-like-skeleton" key={index}><i /><b /><b /></div>)}
    </ScrollableShelfRow> : error ? <p className="discovery-shelf-empty">Could not load artist suggestions.</p> : artists.length ?
      <ScrollableShelfRow label="Artist suggestions" className="you-might-like-row">{artists.map((artist) => <button className="discovery-shelf-card you-might-like-card" key={artist.id} onClick={() => onChoose(artist)}>
        <ArtistArt artist={artist} /><strong>{artist.name}</strong><small>Artist</small>
      </button>)}</ScrollableShelfRow> : <p className="discovery-shelf-empty">Play or save more music to discover artists.</p>}
  </section>;
}
