import { Heart, ListMusic, Music2, Youtube } from "lucide-react";
import type { Track } from "../../lib/api";
import { Cover } from "../../app/Artwork";
import { Empty } from "../../components/EmptyState";
import { compareCollectionUsage, sourceId } from "../../app/playbackSource";
import type { CollectionUsage } from "../../app/playbackSource";

type Playlist = { id: string; name: string; trackIds: number[] };
type Collection = { key: string; title: string; subtitle: string; tracks: Track[] };

export function MobileLibraryScreen({ collectionUsage, favorites, availableTracks, playlists, youtubePlaylist, trackMap, hiddenTrackSet, onOpenFavorites, onOpenSongs, onOpenPlaylist }: {
  collectionUsage: CollectionUsage;
  favorites: number[];
  availableTracks: Track[];
  playlists: Playlist[];
  youtubePlaylist: Playlist | undefined;
  trackMap: Map<number, Track>;
  hiddenTrackSet: Set<number>;
  onOpenFavorites: () => void;
  onOpenSongs: () => void;
  onOpenPlaylist: (collection: Collection) => void;
}) {
  const toCollection = (playlist: Playlist): Collection => ({ key: playlist.id, title: playlist.name, subtitle: "", tracks: playlist.trackIds.flatMap((id) => !hiddenTrackSet.has(id) && trackMap.get(id) ? [trackMap.get(id)!] : []) });
  const youtube = toCollection(youtubePlaylist ?? { id: "michoplay-youtube", name: "YouTube", trackIds: [] });
  const userPlaylists = playlists.filter((playlist) => playlist.name.trim().toLocaleLowerCase() !== "youtube");
  const rows = [
    {
      id: sourceId("favorites"), title: "Liked Songs", subtitle: `${favorites.length} songs · Playlist`,
      keys: favorites.flatMap((id) => trackMap.get(id)?.artworkKey ?? []),
      icon: <Heart size={23} fill="currentColor"/>, liked: true, open: onOpenFavorites,
    },
    {
      id: sourceId("songs"), title: "All Songs", subtitle: `${availableTracks.length} ${availableTracks.length === 1 ? "song" : "songs"} · Library`,
      keys: availableTracks.map((track) => track.artworkKey), icon: <Music2 size={23}/>, liked: false, open: onOpenSongs,
    },
    {
      id: sourceId("playlist", youtube.key), title: "YouTube", subtitle: `${youtube.tracks.length} songs · Playlist`,
      keys: youtube.tracks.map((track) => track.artworkKey), icon: <Youtube size={23}/>, liked: false, open: () => onOpenPlaylist(youtube),
    },
    ...userPlaylists.map((playlist) => {
      const item = toCollection(playlist);
      return {
        id: sourceId("playlist", item.key), title: playlist.name, subtitle: `${item.tracks.length} songs · Playlist`,
        keys: item.tracks.map((track) => track.artworkKey), icon: <ListMusic size={23}/>, liked: false, open: () => onOpenPlaylist(item),
      };
    }),
  ].sort((a, b) => compareCollectionUsage(collectionUsage, a.id, b.id));
  return <div className="mobile-library-view"><div className="mobile-library-list">
    {rows.map((row) => <button className="mobile-library-row" key={row.id} onClick={row.open}>
      <Cover className={`mobile-library-cover ${row.liked ? "liked-cover" : ""}`} keys={row.keys} icon={row.icon}/>
      <span><strong>{row.title}</strong><small>{row.subtitle}</small></span>
    </button>)}
    {!userPlaylists.length && <Empty title="Your playlists will appear here" description="Create a playlist or import music using the + button."/>}
  </div></div>;
}
