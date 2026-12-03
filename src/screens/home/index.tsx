import { AudioLines, Disc3, FolderOpen, Plus } from "lucide-react";
import type { Track } from "../../lib/api";
import { Cover } from "../../app/Artwork";
import { Empty } from "../../components/EmptyState";
import { useHorizontalDragScroll } from "../../components/library/useHorizontalDragScroll";
import { HomeQuickLinks } from "./quick-links";
import { HomeReplayShelf } from "./replay-shelf";
import type { HomeReplayTarget } from "./replay-shelf";

type Collection = {
  key: string;
  title: string;
  subtitle: string;
  tracks: Track[];
};
type Section = "Replay" | "Songs" | "Albums" | "Artists" | "Playlists" | "Folders";

function compareCollectionsByDateAdded(a: Collection, b: Collection) {
  const newestAddedAt = (collection: Collection) =>
    collection.tracks.reduce(
      (newest, track) => Math.max(newest, track.addedAt),
      0,
    );
  return (
    newestAddedAt(b) - newestAddedAt(a) ||
    a.title.localeCompare(b.title, undefined, {
      numeric: true,
      sensitivity: "base",
    })
  );
}

export function HomeScreen({
  albums,
  artists,
  availableTracks,
  folders,
  isScanning,
  navigate,
  openReplay,
  openYoutube,
  openSpotify,
  favoriteCount,
  openFavorites,
  chooseLibrarySource,
  openFolder,
  openAlbum,
  openArtist,
}: {
  albums: Collection[];
  artists: Collection[];
  availableTracks: Track[];
  folders: Collection[];
  isScanning: boolean;
  navigate: (section: Section) => void;
  openReplay: (target: HomeReplayTarget) => void;
  openYoutube: () => void;
  openSpotify?: () => void;
  favoriteCount: number;
  openFavorites: () => void;
  chooseLibrarySource: () => void;
  openFolder: (folder: Collection) => void;
  openAlbum: (album: Collection) => void;
  openArtist: (artist: Collection) => void;
}) {
  const folderItems = folders
    .map((folder) => ({
      ...folder,
      label: "Folder",
      meta: `${folder.tracks.length} songs`,
      onOpen: () => openFolder(folder),
    }))
    .sort(compareCollectionsByDateAdded);
  const albumItems = albums
    .map((album) => ({
      ...album,
      label: "Album",
      meta: album.subtitle || `${album.tracks.length} songs`,
      onOpen: () => openAlbum(album),
    }))
    .sort(compareCollectionsByDateAdded);
  const artistItems = artists
    .map((artist) => ({
      ...artist,
      label: "Artist",
      meta: `${artist.tracks.length} songs`,
      onOpen: () => openArtist(artist),
    }))
    .sort(compareCollectionsByDateAdded);
  return (
    <div className="home-section android-home">
      <HomeQuickLinks
        songCount={availableTracks.length}
        onNavigate={navigate}
        onYoutube={openYoutube}
        onSpotify={openSpotify}
        favoriteCount={favoriteCount}
        onFavorites={openFavorites}
      />
      <HomeReplayShelf onOpen={openReplay} />
      <HomeArtShelf
        title="Folders"
        items={folderItems}
        onViewAll={() => navigate("Folders")}
      />
      {!folders.length && (
        <Empty
          title={isScanning ? "Scanning music…" : "Your music starts here"}
          description="Import audio files to build your library on this device."
          action={
            <button
              className="primary-button"
              disabled={isScanning}
              onClick={chooseLibrarySource}
            >
              <Plus size={15} />
              Import audio
            </button>
          }
        />
      )}
      {albumItems.length > 0 && (
        <HomeArtShelf
          title="Albums"
          items={albumItems}
          onViewAll={() => navigate("Albums")}
        />
      )}
      {artistItems.length > 0 && (
        <HomeArtShelf
          title="Artists"
          items={artistItems}
          onViewAll={() => navigate("Artists")}
        />
      )}
    </div>
  );
}

type ShelfItem = {
  key: string;
  title: string;
  label: string;
  meta: string;
  tracks: Track[];
  onOpen: () => void;
};
function HomeArtShelf({
  title,
  items,
  onViewAll,
}: {
  title: string;
  items: ShelfItem[];
  onViewAll: () => void;
}) {
  const dragScroll = useHorizontalDragScroll();
  return (
    <section className="home-art-shelf" aria-label={title}>
      <header className="home-art-shelf-heading">
        <h2>{title}</h2>
        <div>
          <button
            className="home-shelf-action home-shelf-view-all"
            onClick={onViewAll}
          >
            Show all
          </button>
        </div>
      </header>
      {items.length > 0 && (
        <div
          ref={dragScroll.scrollRef}
          className="home-art-shelf-row"
          onPointerDown={dragScroll.onPointerDown}
          onPointerMove={dragScroll.onPointerMove}
          onPointerUp={dragScroll.onPointerUp}
          onPointerCancel={dragScroll.onPointerCancel}
          onClickCapture={dragScroll.onClickCapture}
        >
          {items.map((item) => (
            <button
              key={item.key}
              className="home-art-card"
              onClick={item.onOpen}
            >
              <Cover
                className="home-art-card-cover"
                keys={item.tracks.map((track) => track.artworkKey)}
                icon={
                  item.label === "Folder" ? (
                    <FolderOpen size={30} />
                  ) : item.label === "Artist" ? (
                    <AudioLines size={30} />
                  ) : (
                    <Disc3 size={30} />
                  )
                }
              />
              <span className="home-art-card-label">{item.label}</span>
              <strong>{item.title}</strong>
              <small>{item.meta}</small>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
