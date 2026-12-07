import { memo, useLayoutEffect, useMemo, useRef } from "react";
import { useReplayLaunch } from "../../features/replay/useReplayLaunch";
import { StoryPlayer } from "../../features/replay/StoryPlayer";
import { AudioLines, Disc3, FolderOpen, Plus } from "lucide-react";
import type { Track } from "../../lib/api";
import { Cover } from "../../app/Artwork";
import { Empty } from "../../components/EmptyState";
import { useHorizontalDragScroll } from "../../components/library/useHorizontalDragScroll";
import { discoverCategories } from "../discover/categories";
import { HomeQuickLinks } from "./quick-links";
import { HomeReplayShelf } from "./replay-shelf";

type Collection = {
  key: string;
  title: string;
  subtitle: string;
  tracks: Track[];
};
type Section = "Replay" | "Songs" | "Albums" | "Artists" | "Playlists" | "Folders";


function compareCollectionsByDateAdded(a: Collection & { newestAddedAt: number }, b: Collection & { newestAddedAt: number }) {
  return b.newestAddedAt - a.newestAddedAt || a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: "base" });
}
const newestAddedAt = (collection: Collection) => collection.tracks.reduce((newest, track) => Math.max(newest, track.addedAt), 0);

function HomeContent({
  albums,
  artists,
  availableTracks,
  folders,
  isScanning,
  navigate,
  openReplayPage,
  currentTrackId,
  openYoutube,
  openSpotify,
  openDiscover,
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
  openReplayPage: () => void;
  currentTrackId: number | null;
  openYoutube: () => void;
  openSpotify?: () => void;
  openDiscover?: (query?: string) => void;
  favoriteCount: number;
  openFavorites: () => void;
  chooseLibrarySource: () => void;
  openFolder: (folder: Collection) => void;
  openAlbum: (album: Collection) => void;
  openArtist: (artist: Collection) => void;
}) {
  const replay = useReplayLaunch(availableTracks, currentTrackId);
  const discoverScroll = useHorizontalDragScroll();
  const folderItems = useMemo(() => folders
    .map((folder) => ({
      ...folder,
      newestAddedAt: newestAddedAt(folder),
      label: "Folder",
      meta: `${folder.tracks.length} songs`,
      onOpen: () => openFolder(folder),
    }))
    .sort(compareCollectionsByDateAdded), [folders, openFolder]);
  const albumItems = useMemo(() => albums
    .map((album) => ({
      ...album,
      newestAddedAt: newestAddedAt(album),
      label: "Album",
      meta: album.subtitle || `${album.tracks.length} songs`,
      onOpen: () => openAlbum(album),
    }))
    .sort(compareCollectionsByDateAdded), [albums, openAlbum]);
  const artistItems = useMemo(() => artists
    .map((artist) => ({
      ...artist,
      newestAddedAt: newestAddedAt(artist),
      label: "Artist",
      meta: `${artist.tracks.length} songs`,
      onOpen: () => openArtist(artist),
    }))
    .sort(compareCollectionsByDateAdded), [artists, openArtist]);
  return (
    <div className="home-section android-home">
      <HomeQuickLinks
        songCount={availableTracks.length}
        onNavigate={navigate}
        onYoutube={openYoutube}
        onSpotify={openSpotify}
        onDiscover={openDiscover}
        favoriteCount={favoriteCount}
        onFavorites={openFavorites}
      />
      <section className="home-art-shelf home-discover-shelf" aria-label="Discover music">
        <header className="home-art-shelf-heading">
          <h2>Discover</h2>
          <div><button className="home-shelf-action home-shelf-view-all" onClick={() => openDiscover?.()}>Browse all</button></div>
        </header>
        <div
          ref={discoverScroll.scrollRef}
          className="home-art-shelf-row home-discover-prompts"
          onPointerDown={discoverScroll.onPointerDown}
          onPointerMove={discoverScroll.onPointerMove}
          onPointerUp={discoverScroll.onPointerUp}
          onPointerCancel={discoverScroll.onPointerCancel}
          onClickCapture={discoverScroll.onClickCapture}
        >
          {discoverCategories.map(({ title, query, icon: Icon }) => <button key={title} className="home-discover-card" onClick={() => openDiscover?.(query)}>
            <strong>{title}</strong>
            <span className="home-discover-card-art" aria-hidden="true"><Icon size={52} strokeWidth={1.6} /></span>
          </button>)}
        </div>
      </section>
      <HomeReplayShelf onOpenPage={openReplayPage} pending={replay.pending}
        onOpen={(target) => void replay.open(target === "songs" ? "tracks" : target === "insights" ? "habits" : "intro")} />
      {replay.pending && <button className="text-action" onClick={replay.close}>Cancel</button>}
      {replay.error && <p role="alert">{replay.error}</p>}
      {replay.launch && <StoryPlayer data={replay.launch.data} audio={replay.launch.audio}
        initialStory={replay.launch.initialStory} onClose={replay.close} />}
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
          {items.slice(0, 24).map((item) => (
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

const MemoHomeContent = memo(HomeContent);
type HomeProps = Parameters<typeof HomeContent>[0];
/** Playback positions change frequently; keep the library shelves out of those renders. */
export function HomeScreen(props: HomeProps) {
  const latest = useRef(props);
  useLayoutEffect(() => { latest.current = props; });
  const actions = useMemo(() => ({
    navigate: (...args: Parameters<HomeProps["navigate"]>) => latest.current.navigate(...args),
    openReplayPage: () => latest.current.openReplayPage(),
    openYoutube: () => latest.current.openYoutube(),
    openSpotify: () => latest.current.openSpotify?.(),
    openDiscover: (...args: Parameters<NonNullable<HomeProps["openDiscover"]>>) => latest.current.openDiscover?.(...args),
    openFavorites: () => latest.current.openFavorites(),
    chooseLibrarySource: () => latest.current.chooseLibrarySource(),
    openFolder: (...args: Parameters<HomeProps["openFolder"]>) => latest.current.openFolder(...args),
    openAlbum: (...args: Parameters<HomeProps["openAlbum"]>) => latest.current.openAlbum(...args),
    openArtist: (...args: Parameters<HomeProps["openArtist"]>) => latest.current.openArtist(...args),
  }), []);
  return <MemoHomeContent {...props} {...actions} openSpotify={props.openSpotify ? actions.openSpotify : undefined} openDiscover={props.openDiscover ? actions.openDiscover : undefined} />;
}
