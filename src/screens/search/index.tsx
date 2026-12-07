import { LyricsBadge } from "../../components/LyricsBadge";
import { Download, Music2, Search, X, Youtube } from "lucide-react";
import { type MouseEvent, useMemo } from "react";
import type { Track, YoutubeSearchResult } from "../../lib/api";
import { createLibraryTrackMatcher } from "../../lib/catalogue-downloads";
import type { DiscoveryTrack } from "../../lib/discovery-contract";
import { youtubeResultSizeText } from "../../lib/youtube-size";
import { useBufferedSearch } from "../../app/components/SearchInputs";
import { DiscoverCategories } from "../discover/categories";
import { DiscoveryShelf, YouMightLikeShelf } from "../discover/DiscoveryShelf";
import { SearchResultButton } from "./GlobalSearchResultButton";

type SearchResult = { type: "Song" | "Folder" | "Album" | "Artist" | "Playlist"; title: string; subtitle: string; artworkKey: string | null; trackId?: number; hasLyrics?: boolean };
type RecentSearch = { query: string; result: SearchResult | null };

function durationLabel(seconds: number) { const safeSeconds = Math.max(0, Math.floor(seconds)); return `${Math.floor(safeSeconds / 60)}:${String(safeSeconds % 60).padStart(2, "0")}`; }

export function MobileSearchScreen({ search, onSearch, youtubeEnabled, youtubeSearching, youtubeResults, youtubeLimit, youtubeHasMore, youtubeLoadingMore, youtubeError, onYoutubeDownload, onLoadMoreYoutube, searchResults, recentSearchResults, onChooseResult, onResultMenu, onLoadRecentSearch, onClearRecentSearches, currentTrackId, isPlaying, listeningArtists = [], artistSeeds = [], discoveryTracks = [], discoveryLoading = false, discoveryError = "", onDiscoveryDownload, onDiscover, onBrowseArtists, onDiscoveryOpen, libraryTracks, onPlayLibraryTrack }: {
  search: string;
  onSearch: (value: string) => void;
  youtubeEnabled: boolean;
  youtubeSearching: boolean;
  youtubeResults: YoutubeSearchResult[];
  youtubeLimit: number;
  youtubeHasMore: boolean;
  youtubeLoadingMore: boolean;
  youtubeError: string;
  onYoutubeDownload: (result: YoutubeSearchResult, query: string, source: DOMRect) => void;
  onLoadMoreYoutube: () => void;
  searchResults: SearchResult[];
  recentSearchResults: RecentSearch[];
  onChooseResult: (result: SearchResult) => void;
  onResultMenu: (result: SearchResult, event: MouseEvent<HTMLButtonElement>) => void;
  onLoadRecentSearch: (query: string) => void;
  onClearRecentSearches: () => void;
  currentTrackId: number | null;
  isPlaying: boolean;
  listeningArtists?: string[];
  artistSeeds?: { name: string; playCount: number }[];
  discoveryTracks?: DiscoveryTrack[];
  discoveryLoading?: boolean;
  discoveryError?: string;
  onDiscover: (query?: string) => void;
  onBrowseArtists: (seedArtist: string) => void;
  onDiscoveryOpen: (track: DiscoveryTrack) => void;
  libraryTracks: Track[];
  onPlayLibraryTrack: (track: Track) => void;
  onDiscoveryDownload?: (track: DiscoveryTrack, query: string) => void;
}) {
  const [draft, update] = useBufferedSearch(search, onSearch);
  const findLibraryTrack = useMemo(() => createLibraryTrackMatcher(libraryTracks), [libraryTracks]);
  const findDiscoveryLibraryTrack = useMemo(() => (track: DiscoveryTrack) => findLibraryTrack({ title: track.name, artist: track.artist }), [findLibraryTrack]);
  const hasQuery = Boolean(draft.trim());
  return <div className="mobile-search-view">
    <div className="mobile-search-toolbar"><label className="mobile-search-input"><Search size={22}/><input aria-label="Search all music" placeholder="Search all music" value={draft} onChange={(event) => update(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}/>{draft && <button aria-label="Clear search" onClick={() => update("")}><X size={19}/></button>}</label></div>
    {!hasQuery && <section className="mobile-discover-browse"><div className="mobile-discover-heading"><h2>Discover</h2><button onClick={() => onDiscover()}>Browse all</button></div><DiscoverCategories limit={6} onChoose={onDiscover}/>
      {artistSeeds.length > 0 && <YouMightLikeShelf compact seedArtists={artistSeeds} onChoose={(artist) => onDiscover(artist.name)} onShowMore={onBrowseArtists} />}
      {listeningArtists[0] ? <DiscoveryShelf title={`Because you listen to ${listeningArtists[0]}`} query={`${listeningArtists[0]} new songs`} libraryTrackFor={findDiscoveryLibraryTrack} onPlayLibraryTrack={onPlayLibraryTrack} onOpen={onDiscoveryOpen} onShowMore={() => onDiscover(`${listeningArtists[0]} new songs`)} /> : <div className="mobile-listening-empty"><strong>Made for your listening</strong><span>Play a few songs to find artists and sounds picked for you.</span></div>}
    </section>}
    {youtubeEnabled && hasQuery && search.trim().length >= 2 && <section className="mobile-youtube-search-results"><h2>YouTube</h2>{youtubeSearching ? <div className="mobile-youtube-search-loading" role="status" aria-label="Loading YouTube results">{Array.from({ length: 2 }, (_, index) => <div className="mobile-youtube-result-skeleton" key={index}><span/><div><i/><i/></div></div>)}</div> : youtubeResults.length ? <><div className="mobile-youtube-results-scroll" role="region" aria-label="YouTube search results">{youtubeResults.slice(0, youtubeLimit).map((result) => <article className="mobile-youtube-search-result" key={result.id}><button className="mobile-youtube-search-open" onClick={(event) => onYoutubeDownload(result, search, event.currentTarget.getBoundingClientRect())}><span>{result.thumbnail ? <img src={result.thumbnail} alt="" loading="lazy"/> : <Youtube size={18}/>}</span><span className="mobile-youtube-search-copy"><strong>{result.title}</strong><small>{result.hasLyrics && <LyricsBadge />}{result.isPlaylist ? "Playlist · Size varies" : `${result.durationSeconds == null ? "YouTube" : durationLabel(result.durationSeconds)} · ${youtubeResultSizeText(result.durationSeconds, result.isPlaylist)}`}</small></span></button></article>)}</div>{youtubeHasMore && <button className="youtube-load-more mobile-youtube-load-more" disabled={youtubeLoadingMore} onClick={onLoadMoreYoutube}>{youtubeLoadingMore ? "Loading YouTube results…" : "Load more"}</button>}</> : youtubeError ? <p>{youtubeError}</p> : <p>No YouTube matches.</p>}</section>}
    {hasQuery && search.trim().length >= 2 && <section className="mobile-discovery-search-results"><div className="mobile-discover-heading"><h2>Discover</h2><button onClick={() => onDiscover(search)}>Show all</button></div>{discoveryLoading ? <div className="mobile-youtube-search-loading" role="status" aria-label="Loading Discovery results">{Array.from({ length: 2 }, (_, index) => <div className="mobile-youtube-result-skeleton" key={index}><span/><div><i/><i/></div></div>)}</div> : discoveryError ? <p>{discoveryError}</p> : discoveryTracks.length ? <div className="mobile-youtube-results-scroll" role="region" aria-label="Discovery results">{discoveryTracks.slice(0, 8).map((track) => <article className="mobile-youtube-search-result" key={track.id || `${track.name}-${track.artist}`}><button className="mobile-youtube-search-open" onClick={() => onDiscoveryOpen(track)} aria-label={`Open ${track.name} radio`}><span>{track.artwork ? <img src={track.artwork} alt="" loading="lazy" referrerPolicy="no-referrer"/> : <Music2 size={18}/>}</span><span className="mobile-youtube-search-copy"><strong>{track.name}</strong><small>{track.artist}</small></span></button><button className="mobile-discovery-download" aria-label={`Download ${track.name}`} onClick={() => onDiscoveryDownload?.(track, search)}><Download size={19}/></button></article>)}</div> : <p>No catalogue matches.</p>}</section>}
    {youtubeEnabled && hasQuery && search.trim().length >= 2 && searchResults.length > 0 && <div className="mobile-search-local-divider" role="separator"><span>Local results</span></div>}
    {hasQuery ? searchResults.length ? <div className="mobile-search-results">{["Song", "Artist", "Album", "Folder", "Playlist"].map((type) => { const group = searchResults.filter((result) => result.type === type); return group.length ? <section className="mobile-result-group" key={type}><h2>{type === "Song" ? "Songs" : `${type}s`}</h2>{group.map((result) => <SearchResultButton key={`${result.type}-${result.title}-${result.subtitle}`} result={result} onClick={() => onChooseResult(result)} onMenu={result.type === "Song" ? (event) => onResultMenu(result, event) : undefined} isPlaying={result.trackId === currentTrackId && isPlaying} showPlayHover={false}/>)}</section> : null; })}</div> : null : recentSearchResults.length ? <section className="mobile-result-group mobile-recent-searches"><div className="mobile-recent-searches-heading"><h2>Recent searches</h2><button type="button" onClick={onClearRecentSearches}>Clear</button></div>{recentSearchResults.map(({ query, result }) => result ? <SearchResultButton key={query} result={result} onClick={() => onLoadRecentSearch(query)} onMenu={result.type === "Song" ? (event) => onResultMenu(result, event) : undefined} showPlayHover={false}/> : null)}</section> : null}
  </div>;
}
