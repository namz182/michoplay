import { LibraryOutbox, acknowledgeEvents, reconcileLibrary, songIdentity, type LibraryMutation } from "../lib/account-sync";
import { sourceId, pageSourceId, readCollectionUsage, compareCollectionUsage } from "./playbackSource";
import { loadLaunchView } from "./launchView";
import { samePlayerSnapshot } from "./playerSnapshot";
import {
  Fragment,
  lazy,
  Suspense,
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  CSSProperties,
  MouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { addPluginListener, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrent as getCurrentDeepLinks, onOpenUrl } from "@tauri-apps/plugin-deep-link";
import { getVersion, onBackButtonPress } from "@tauri-apps/api/app";
import {
  AudioLines,
  Columns2,
  Compass,
  Radio,
  ArrowRight,
  Disc3,
  Heart,
  ListMusic,
  Music2,
  Play,
  Plus,
  Search,
  Shuffle,
  LoaderCircle,
  Mic2,
  SkipBack,
  SkipForward,
  Settings2,
  MoreHorizontal,
  FolderOpen,
  Pause,
  Trash2,
  X,
  PanelRightClose,
  PanelRightOpen,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  GripVertical,
  RefreshCw,
  Pencil,
  Youtube,
  ListFilter,
  List,
  AlignJustify,
  Check,
  Timer,
  Volume2,
  Download,
  EyeOff,
  Maximize2,
  Minimize2,
  MoreVertical,
  Github,
  Globe2,
  Bug,
  ImageIcon,
  Share2,
} from "lucide-react";
import { api } from "../lib/api";
import { isKnownArtist, shareLinks, sharedLinkFromUrl, type SharedLinkReference } from "../lib/share-links";
import { backend, backendRequest, BackendError, apiToken, type BackendSettings, type BackendUser, type ListeningEvent, type CloudPlaylist } from "../lib/backend";
import { authCallbackFromUrl, beginGoogleSignIn, clearBackendSession, deviceNameAndPlatform, exchangeGoogleCode, saveBackendUser, savedBackendUser, takePkceVerifier, finishPkceFlow } from "../lib/auth";
import { saveStoredData, stored, flushStoredData } from "../lib/storage";
import type {
  PlayerSnapshot,
  Track,
  LyricsData,
  YoutubeDownload,
  YoutubeDownloadPlaylist,
  YoutubeSearchResult,
} from "../lib/api";
import {
  MobileAboutPage,
  MobileSettingsPage,
  SettingsPage,
} from "../screens/settings";
import { ReplayScreen } from "../features/replay/ReplayScreen";
import { HomeScreen } from "../screens/home";
import { MobileDownloadsScreen } from "../screens/downloads";
import { MobileLibraryScreen } from "../screens/library";
import { TrackRows, type CloudSongRow } from "../screens/library/TrackRows";
import { MobileSearchScreen } from "../screens/search";
import { SearchResultButton as GlobalSearchResultButton } from "../screens/search/GlobalSearchResultButton";
import { Empty } from "../components/EmptyState";
import { CollectionGrid } from "../components/library/CollectionGrid";
import packageInfo from "../../package.json";
import { youtubeDownloadErrorText } from "../lib/youtube-size";
import { Cover, useArtwork } from "./Artwork";
import { EyePauseTracker } from "./EyePauseTracker";
import { ParticleVisualizer } from "./ParticleVisualizer";
import { LyricsBadge } from "../components/LyricsBadge";
import { LyricsView } from "../screens/lyrics/LyricsView";
import type { DiscoveryTrack } from "../lib/discovery-contract";
import { matchYoutubeSong, normalizeText, songQuery } from "../lib/catalogue-downloads";
import { PlaylistSelection } from "../components/downloads/PlaylistSelection";
import { DownloadCard } from "../components/downloads/DownloadCard";
import { DownloadProgressList } from "../components/downloads/DownloadProgressList";
import {
  cleanDownloadMetadata,
  createDownloadBatch,
  newestDownloadsFirst,
} from "../lib/downloads";
import {
  BufferedYoutubeSearch,
  DesktopGlobalSearch,
} from "./components/SearchInputs";
import {
  SleepTimerControl,
  sleepTimerLabel,
} from "./components/SleepTimerControl";
import { VolumeControl } from "./components/VolumeControl";
import { MobileNav } from "./components/MobileNav";
import { ProfileMenu } from "./components/ProfileMenu";
import { SharedLinkPreview, type SharedPreviewState, type SharedSongItem } from "./components/SharedLinkPreview";
import { TransportControls } from "./components/TransportControls";
import { useYoutubeSearch } from "./useYoutubeSearch";
import type {
  Collection,
  Detail,
  DownloadFeedback,
  GlobalSearchResult,
  ListeningRecord,
  Page,
  Playlist,
  SavedPlaybackSession,
  Section,
  TrackMenu,
  TrackSort,
} from "./types";
import { trackSortOptions } from "./types";
import {
  albumKey,
  coverKeys,
  durationLabel,
  fileToBase64,
  headingTime,
  initialPlayer,
  initialZoomLevel,
  isFinishedYoutubeDownload,
  isNewerVersion,
  navigation,
  normalizeZoom,
  playlistSubmenuPlacement,
  sameYoutubeDownloads,
  storedLibraryRoots,
  time,
  tracksForDownload,
  youtubeFolderInitialResultLimit,
  youtubeGlobalInitialResultLimit,
  youtubeResultSize,
  youtubeSearchPageSize,
  latestReleaseApiUrl,
  michoplayDeveloperUrl,
  michoplayGithubUrl,
  michoplayIssueUrl,
  michoplayWebsiteUrl,
  defaultVolume,
} from "./utils";

const DiscoverScreen = lazy(() => import("../screens/discover/DiscoverScreen").then((module) => ({ default: module.DiscoverScreen })));
const SpotifyImportScreen = lazy(() => import("../screens/spotify/SpotifyImportScreen").then((module) => ({ default: module.SpotifyImportScreen })));

function googleSignInErrorMessage(code: string | null): string {
  switch (code) {
    case "access_denied": return "Google sign-in was cancelled. You can try again whenever you’re ready.";
    case "oauth_state_expired": return "This sign-in expired before MichoPlay could verify it. Start a fresh sign-in and complete it in the same browser session.";
    case "google_not_configured": return "Google sign-in isn’t configured on the MichoPlay server yet. Please contact support.";
    case "google_verification_failed": return "Google couldn’t verify the response. Try again; if it keeps happening, ask support to check the server’s Google OAuth settings.";
    case "google_account_not_verified": return "This Google account doesn’t have a verified email address. Choose a verified account and try again.";
    case "google_response_missing_code": return "Google didn’t return a sign-in code. Start sign-in again.";
    case "email_conflict": return "An account with this email already exists. Contact support to link this Google account.";
    default: return "Google sign-in couldn’t be completed. Check the browser and try again.";
  }
}

function googleSignInExchangeError(error: unknown): string {
  if (error instanceof BackendError) {
    if (error.status === 0) return error.message;
    if (error.status === 401 && /invalid|expired/i.test(error.message)) {
      return "The sign-in code expired before MichoPlay could connect. Start sign-in again and finish it promptly.";
    }
    if (error.status === 409) return "An account with this email already exists. Contact support to link this Google account.";
    if (error.status === 503) return "Google sign-in isn’t configured on the MichoPlay server yet. Please contact support.";
    return error.message;
  }
  return error instanceof Error ? error.message : "MichoPlay couldn’t finish connecting your account. Try again.";
}

const libraryOutbox = new LibraryOutbox({ read: stored, write: saveStoredData, flush: flushStoredData });

export default function App({ initialTracks, cachedTracksRequest }: {
  initialTracks: Track[];
  cachedTracksRequest: Promise<Track[]>;
}) {
  const [launchView] = useState(loadLaunchView);
  const [history, setHistory] = useState({
    entries: [launchView.page],
    index: 0,
  });
  const page = history.entries[history.index];
  const [roots, setRoots] = useState<string[]>(storedLibraryRoots);
  const [tracks, setTracks] = useState<Track[]>(initialTracks);
  const [hiddenTrackIds, setHiddenTrackIds] = useState<number[]>(() => {
    const saved = stored<unknown>("hidden-tracks", []);
    return Array.isArray(saved)
      ? saved.filter((id): id is number => Number.isSafeInteger(id))
      : [];
  });
  const [player, setPlayer] = useState<PlayerSnapshot>(initialPlayer);
  const [savedStartupTrackId] = useState(() => stored<SavedPlaybackSession | null>("playback-session", null)?.currentTrackId ?? null);
  const [playbackSource, setPlaybackSource] = useState<string | null>(() => {
    const saved = stored<SavedPlaybackSession | null>("playback-session", null);
    return typeof saved?.sourceId === "string" ? saved.sourceId : null;
  });
  const playbackSourceRef = useRef(playbackSource);
  const playbackStartChain = useRef(Promise.resolve());
  const [collectionUsage, setCollectionUsage] = useState(() =>
    readCollectionUsage(stored<unknown>("collection-usage", {})),
  );
  const [collectionShuffle, setCollectionShuffle] = useState<Record<string, boolean>>(() => {
    const saved = stored<unknown>("collection-shuffle", {});
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
    return Object.fromEntries(Object.entries(saved).filter((entry): entry is [string, true] => entry[1] === true));
  });
  useEffect(() => {
    saveStoredData("collection-usage", JSON.stringify(collectionUsage));
  }, [collectionUsage]);
  useEffect(() => {
    saveStoredData("collection-shuffle", JSON.stringify(collectionShuffle));
  }, [collectionShuffle]);

  const lastAudibleVolume = useRef(
    Math.max(0.01, stored("volume", defaultVolume())),
  );
  const [fullMode, setFullMode] = useState(false);
  const [fullModeLyrics, setFullModeLyrics] = useState(false);
  const [fullModeVisualizer, setFullModeVisualizer] = useState(false);
  const [fullModeSplitLyrics, setFullModeSplitLyrics] = useState(false);
  const [fullModeSideCollapsed, setFullModeSideCollapsed] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [lyricsMounted, setLyricsMounted] = useState(false);
  const [lyricsText, setLyricsText] = useState<string | null>(null);
  const [lyricsOffsetMs, setLyricsOffsetMs] = useState(0);
  const [lyricsSource, setLyricsSource] = useState<string | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [audioAmplitude, setAudioAmplitude] = useState(0);
  const lyricsRequestVersion = useRef(0);
  const [mobileLyricsExpanded, setMobileLyricsExpanded] = useState(false);
  const [mobilePlayerLyricsOpen, setMobilePlayerLyricsOpen] = useState(false);
  const [mobileTrackSwipeOffset, setMobileTrackSwipeOffset] = useState(0);
  const [mobileTrackIsDragging, setMobileTrackIsDragging] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [mobileAboutOpen, setMobileAboutOpen] = useState(false);
  const [appVersion, setAppVersion] = useState(packageInfo.version);
  const [availableUpdate, setAvailableUpdate] = useState<string | null>(null);
  const [deferredUpdatePrompt, setDeferredUpdatePrompt] = useState<
    string | null
  >(null);
  const [fullPanelTab, setFullPanelTab] = useState<"queue" | "browse">("queue");
  const [fullBrowseTab, setFullBrowseTab] = useState<"playlists" | "library">(
    "playlists",
  );
  const [fullBrowsePlaylistId, setFullBrowsePlaylistId] = useState<
    string | null
  >(null);
  const [fullBrowseVisibleLimit, setFullBrowseVisibleLimit] = useState(100);
  const [keepScreenAwake, setKeepScreenAwake] = useState(() =>
    stored("keep-screen-awake-in-full-mode", false),
  );
  const [equalizerBands, setEqualizerBands] = useState<number[]>(() => {
    const saved = stored<number[]>("equalizer-bands", Array(6).fill(0));
    if (!Array.isArray(saved)) return Array(6).fill(0);
    const migrated =
      saved.length === 10
        ? [
            saved[1],
            (saved[2] + saved[3]) / 2,
            saved[4],
            saved[5],
            (saved[6] + saved[7]) / 2,
            saved[9],
          ]
        : saved;
    return migrated.length === 6
      ? migrated.map((value) => Math.max(-12, Math.min(12, Number(value) || 0)))
      : Array(6).fill(0);
  });
  const [equalizerEnabled, setEqualizerEnabled] = useState(() =>
    stored("equalizer-enabled", false),
  );
  const equalizerBandsRef = useRef(equalizerBands);
  const equalizerEnabledRef = useRef(equalizerEnabled);
  equalizerBandsRef.current = equalizerBands;
  equalizerEnabledRef.current = equalizerEnabled;
  const [favorites, setFavorites] = useState<number[]>(() =>
    stored("favorites", []),
  );
  const [playlists, setPlaylists] = useState<Playlist[]>(() =>
    stored("playlists", []),
  );
  const [listeningHistory, setListeningHistory] = useState<ListeningRecord[]>(
    () => stored("listening-history", []),
  );
  const [privateSessionActive, setPrivateSessionActive] = useState(false);
  const [backendUser, setBackendUser] = useState<BackendUser | null>(savedBackendUser);
  const [backendSettings, setBackendSettings] = useState<BackendSettings | null>(() => { const user = savedBackendUser(); return user ? stored(`backend-settings-${user.id}`, null) : null; });
  const [backendLastSyncedAt, setBackendLastSyncedAt] = useState<string | null>(() => {
    const user = savedBackendUser();
    return user ? stored<string | null>(`backend-last-synced-${user.id}`, null) : null;
  });
  const [backendSyncBusy, setBackendSyncBusy] = useState(false);
  const [backendSyncError, setBackendSyncError] = useState("");
  const [syncIssuesOpen, setSyncIssuesOpen] = useState(false);
  const [, setSyncQueueVersion] = useState(0);
  const [cloudFavoriteIds, setCloudFavoriteIds] = useState<Record<string, string>>(() => stored("cloud-favorite-ids", {}));
  const [cloudPlaylistSync, setCloudPlaylistSync] = useState<Record<string, { revision: number; entries: Record<string, string> }>>(() => stored("cloud-playlist-sync", {}));
  const [cloudFavorites, setCloudFavorites] = useState<CloudSongRow[]>(() => stored("cloud-favorites", []));
  const [cloudPlaylists, setCloudPlaylists] = useState<Awaited<ReturnType<typeof backend.playlists>>>(() => stored("cloud-playlists", []));
  const cloudPlaylistSyncRef = useRef(cloudPlaylistSync);
  const accountPullVersion = useRef(0);
  const accountSessionRef = useRef<string | null>(backendUser?.id ?? null);
  const syncStateRef = useRef({ tracks, playlists, favorites, listeningHistory, cloudFavoriteIds, cloudPlaylistSync, backendSettings });
  syncStateRef.current = { tracks, playlists, favorites, listeningHistory, cloudFavoriteIds, cloudPlaylistSync, backendSettings };

  const [backendAuthBusy, setBackendAuthBusy] = useState(false);
  const [dashboardOpening, setDashboardOpening] = useState<"preparing" | "opening" | null>(null);
  const dashboardRequest = useRef(false);
  const [backendAuthError, setBackendAuthError] = useState("");
  const [sharedPreview, setSharedPreview] = useState<SharedPreviewState | null>(null);
  const [sharedDownloadBusy, setSharedDownloadBusy] = useState(false);
  /** The cloud song whose download source is still being resolved, so its row can shimmer. */
  const [pendingCloudDownload, setPendingCloudDownload] = useState<string | null>(null);
  const sharedPreviewRequest = useRef(0);
  const [seekPreviewMs, setSeekPreviewMs] = useState<number | null>(null);
  const seekCommitTimer = useRef<number | null>(null);
  const seekCommitVersion = useRef(0);
  const [search, setSearch] = useState(launchView.search);
  const [searchOpen, setSearchOpen] = useState(launchView.searchOpen);
  const [discoveryInitialQuery, setDiscoveryInitialQuery] = useState("");
  const [discoveryInitialTrack, setDiscoveryInitialTrack] = useState<DiscoveryTrack | null>(null);
  const [discoveryInitialLocalTrack, setDiscoveryInitialLocalTrack] = useState<Track | null>(null);
  const [discoverySeedOverride, setDiscoverySeedOverride] = useState("");
  const [visitedCatalogue, setVisitedCatalogue] = useState({ discover: page.section === "Discover", spotify: page.section === "Spotify" });
  useEffect(() => {
    if (page.section === "Discover") setVisitedCatalogue((prior) => prior.discover ? prior : { ...prior, discover: true });
    if (page.section === "Spotify") setVisitedCatalogue((prior) => prior.spotify ? prior : { ...prior, spotify: true });
  }, [page.section]);
  const [discoveryBrowseRequest, setDiscoveryBrowseRequest] = useState(0);
  const [discoverySearchRequest, setDiscoverySearchRequest] = useState(0);
  const [foldersSearch, setFoldersSearch] = useState("");
  const [globalYoutubeSearchEnabled, setGlobalYoutubeSearchEnabled] = useState(
    () => stored("global-youtube-search-enabled", true),
  );
  const [downloadConcurrency, setDownloadConcurrency] = useState(() => {
    const saved = stored<number>("download-concurrency", 5);
    return Number.isFinite(saved)
      ? Math.min(10, Math.max(1, Math.round(saved)))
      : 5;
  });
  const [browserOnline, setBrowserOnline] = useState(() => navigator.onLine);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    const saved = stored<unknown>("recent-searches", []);
    return Array.isArray(saved)
      ? saved
          .filter((value): value is string => typeof value === "string")
          .slice(0, 8)
      : [];
  });
  const [inlineSearch, setInlineSearch] = useState(launchView.inlineSearch);
  const [playlistSearchOpen, setPlaylistSearchOpen] = useState(launchView.playlistSearchOpen);
  const [message, setMessageState] = useState("");
  const messageTimeout = useRef<number | null>(null);
  const oauthCodesHandled = useRef(new Set<string>());
  const listeningFlushInFlight = useRef(false);
  const backendSyncInFlight = useRef(false);
  const historyPullSignature = useRef<string | null>(null);
  const setMessage = useCallback((next: string) => {
    if (messageTimeout.current !== null) {
      window.clearTimeout(messageTimeout.current);
      messageTimeout.current = null;
    }
    setMessageState(next);
  }, []);
  const showToast = useCallback((next: string) => {
    const safeMessage = /SQLSTATE|PDOException|Illuminate\\|Symfony\\Component\\HttpKernel|Connection:\s*(mysql|pgsql|sqlite)|\bSQL:\s*(insert|select|update|delete)\b|#[0-9]+\s+\/.*\/vendor\//i.test(next)
      ? "MichoPlay couldn’t complete that request. Please try again."
      : next;
    setMessage(safeMessage);
    if (!safeMessage) return;
    messageTimeout.current = window.setTimeout(() => {
      messageTimeout.current = null;
      setMessageState((current) => (current === safeMessage ? "" : current));
    }, 4500);
  }, [setMessage]);
  const [manualScanning, setScanning] = useState(false);
  const [startupScanning, setStartupScanning] = useState(() => isTauri());
  const scanning = manualScanning || startupScanning;
  const [scanNotificationDismissed, setScanNotificationDismissed] =
    useState(false);
  const [scanPhase, setScanPhase] = useState<string | null>(null);
  const [startupLoading, setStartupLoading] = useState(() => isTauri() && initialTracks.length === 0);
  const [startupPhase, setStartupPhase] = useState("Preparing your library…");
  useEffect(() => {
    if (scanning) setScanNotificationDismissed(false);
  }, [scanning]);
  useEffect(() => {
    return () => {
      if (messageTimeout.current !== null)
        window.clearTimeout(messageTimeout.current);
    };
  }, []);
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<{ phase: string; processed: number; total: number }>(
      "library-scan-progress",
      ({ payload }) => {
        if (!active) return;
        if (["Complete", "Cancelled", "Failed"].includes(payload.phase))
          setScanPhase(null);
        else setScanPhase(payload.phase);
      },
    ).then((dispose) => {
      unlisten = dispose;
      if (!active) dispose();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);
  const [menu, setMenu] = useState<TrackMenu | null>(null);
  const [metadataTrack, setMetadataTrack] = useState<Track | null>(null);
  const [metadataDraft, setMetadataDraft] = useState({
    title: "",
    artist: "",
    album: "",
    releaseDate: "",
  });
  const [metadataSaving, setMetadataSaving] = useState(false);
  const [metadataError, setMetadataError] = useState("");
  const [metadataSheetDragY, setMetadataSheetDragY] = useState(0);
  const [metadataSheetDragging, setMetadataSheetDragging] = useState(false);
  const metadataSheetDrag = useRef<{
    startY: number;
    lastY: number;
    lastAt: number;
    velocity: number;
  } | null>(null);
  const appFrameRef = useRef<HTMLElement>(null);
  const contentScrollRef = useRef<HTMLElement>(null);
  const trackMenuRef = useRef<HTMLDivElement>(null);
  const playlistSubmenuRef = useRef<HTMLDivElement>(null);
  const [playlistSubmenu, setPlaylistSubmenu] = useState(false);
  const [playlistSearch, setPlaylistSearch] = useState("");
  /** Mobile replaces the nested submenu with its own sheet. */
  const [playlistPicker, setPlaylistPicker] = useState<Track | null>(null);
  const [playlistUsage, setPlaylistUsage] = useState<Record<string, number>>(
    () => stored("playlist-usage", {}),
  );
  const [appMenu, setAppMenu] = useState(false);
  const [playlistActionsOpen, setPlaylistActionsOpen] = useState(false);
  const [playlistDownloadBusy, setPlaylistDownloadBusy] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{
    target?: Track;
    playlist?: Playlist;
    tracks?: Track[];
    sourceTitle?: string;
  } | null>(null);
  const [confirmation, setConfirmation] = useState<{
    title: string;
    message: string;
    label: string;
    confirm: () => void | boolean | Promise<void | boolean>;
  } | null>(null);
  const [confirmationBusy, setConfirmationBusy] = useState(false);
  const [confirmationError, setConfirmationError] = useState<string | null>(
    null,
  );
  const [playlistName, setPlaylistName] = useState("");
  const [sidebarWidth, setSidebarWidth] = useState(() =>
    Math.max(184, Math.min(360, stored<number>("sidebar-width", 248))),
  );
  const [panelWidth, setPanelWidth] = useState(() =>
    Math.max(250, Math.min(460, stored<number>("panel-width", 320))),
  );
  const [showPanel, setShowPanel] = useState(() =>
    stored("show-now-playing", false),
  );
  const [panelView, setPanelView] = useState<"now-playing" | "downloads">(
    "now-playing",
  );
  const [compact, setCompact] = useState(() => stored("compact", false));
  const [sortBy, setSortBy] = useState<TrackSort>(() => {
    const saved = stored<string>("collection-sort", launchView.sortBy);
    if (saved === "title") return "titleAsc";
    if (saved === "duration") return "durationAsc";
    return trackSortOptions.some((option) => option.key === saved)
      ? (saved as TrackSort)
      : "recentlyAdded";
  });
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [mobileTab, restoreMobileTab] = useState<
    "home" | "search" | "library" | "youtube" | "downloads"
  >(launchView.mobileTab);
  const [mobileLibraryActionsOpen, setMobileLibraryActionsOpen] =
    useState(false);
  const [sidebarLibrarySearch, setSidebarLibrarySearch] = useState("");
  const [sidebarLibrarySort, setSidebarLibrarySort] = useState<"frequent" | "az">(
    "frequent",
  );
  const [mobilePlayerOpen, setMobilePlayerOpen] = useState(false);
  const [mobileQueueOpen, setMobileQueueOpen] = useState(false);
  const [mobileQueueEditing, setMobileQueueEditing] = useState(false);
  const [queueExpanded, setQueueExpanded] = useState(false);
  const [mobileQueueReorder, setMobileQueueReorder] = useState<{
    from: number;
    to: number;
    offset: number;
    active: boolean;
    rowHeight: number;
  } | null>(null);
  const mobileQueueReorderRef = useRef<{
    from: number;
    to: number;
    offset: number;
    active: boolean;
    pointerId: number;
    startY: number;
    startScrollTop: number;
    rowHeight: number;
    /** Row layout captured when the drag began, in list content coordinates. */
    slots: { index: number; top: number; height: number }[];
  } | null>(null);
  const mobileQueueListRef = useRef<HTMLDivElement>(null);
  const [mobileQueueSwipe, setMobileQueueSwipe] = useState<{
    index: number;
    offset: number;
    width: number;
    releasing: boolean;
  } | null>(null);
  const mobileQueueSwipeRef = useRef<{
    index: number;
    pointerId: number;
    startX: number;
    startY: number;
    width: number;
    /** Undecided until the gesture commits to one direction. */
    axis: "undecided" | "horizontal" | "vertical";
  } | null>(null);
  const [mobileSleepTimerOpen, setMobileSleepTimerOpen] = useState(false);
  const [addSongsPlaylistId, setAddSongsPlaylistId] = useState<string | null>(
    null,
  );
  const [addSongsSelected, setAddSongsSelected] = useState<number[]>([]);
  const [addSongsSearch, setAddSongsSearch] = useState("");
  const [addSongsVisibleLimit, setAddSongsVisibleLimit] = useState(100);
  const [mobileSheetDrag, setMobileSheetDrag] = useState<{
    sheet: string;
    offset: number;
    dragging: boolean;
  } | null>(null);
  const mobileSheetDragState = useRef<{
    sheet: string;
    startY: number;
    lastY: number;
    lastAt: number;
    velocity: number;
  } | null>(null);
  const mobileSheetSuppressClick = useRef(false);
  const mobileTrackSwipeStartX = useRef<number | null>(null);
  const mobileTrackSwipeMoved = useRef(false);
  const [youtubeDirectory, setYoutubeDirectory] = useState("");
  const [youtubeFolderScanned, setYoutubeFolderScanned] = useState(false);
  const [youtubeQuery, setYoutubeQuery] = useState("");
  const [youtubeDownloads, setYoutubeDownloads] = useState<YoutubeDownload[]>(
    [],
  );
  const [playlistSelection, setPlaylistSelection] =
    useState<YoutubeSearchResult | null>(null);
  const latestYoutubeDownloads = useRef<YoutubeDownload[]>([]);
  const youtubeLibrarySyncInFlight = useRef<Promise<Track[]> | null>(null);
  const youtubeDownloadsVersion = useRef(0);
  const [unseenDownloadIds, setUnseenDownloadIds] = useState<string[]>([]);
  const [downloadFeedback, setDownloadFeedback] =
    useState<DownloadFeedback | null>(null);
  const [globalYoutubeDownloadRequested, setGlobalYoutubeDownloadRequested] =
    useState<string[]>([]);
  const [zoomLevel, setZoomLevel] = useState(initialZoomLevel);
  const [draggedQueue, setDraggedQueue] = useState<number | null>(null);
  const [queueDrop, setQueueDrop] = useState<number | null>(null);
  const queueLayoutRef = useRef(new Map<string, DOMRect>());
  const queueMotionPending = useRef(false);
  const importInput = useRef<HTMLInputElement>(null);
  const downloadNavRef = useRef<HTMLButtonElement>(null);
  const downloadFeedbackVersion = useRef(0);
  const lastStartedTrack = useRef<number | null>(null);

  const playbackRestoreStarted = useRef(false);
  const playbackRestoreComplete = useRef(false);
  const lastPlaybackSaveAt = useRef(0);
  const latestPlayerSnapshot = useRef<PlayerSnapshot>(initialPlayer);
  const tracksRef = useRef<Track[]>(initialTracks);
  const hiddenTrackIdsRef = useRef<number[]>([]);
  tracksRef.current = tracks;
  hiddenTrackIdsRef.current = hiddenTrackIds;
  const youtubeSearchCache = useRef(
    new Map<
      string,
      { results: YoutubeSearchResult[]; savedAt: number; hasMore?: boolean }
    >(),
  );
  const youtubeLyricsProbes = useRef(new Set<string>());
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const completedYoutubeDownloads = useRef(new Set<string>());
  const isAndroid = useMemo(() => /android/i.test(navigator.userAgent), []);
  type NavigationView = {
    mobileTab: typeof mobileTab;
    search: string;
    inlineSearch: string;
    searchOpen: boolean;
    playlistSearchOpen: boolean;
    sortBy: TrackSort;
    scrollTop: number;
    scrollLeft: number;
  };
  const navigationViews = useRef(new Map<number, NavigationView>([[0, launchView]]));
  const scrollRestoration = useRef({ index: -1, interrupted: false });
  useLayoutEffect(() => {
    if (scrollRestoration.current.index === history.index && scrollRestoration.current.interrupted) return;
    scrollRestoration.current = { index: history.index, interrupted: false };
    const content = contentScrollRef.current;
    if (!content) return;
    const view = navigationViews.current.get(history.index);
    const restore = () => {
      content.scrollTop = view?.scrollTop ?? 0;
      content.scrollLeft = view?.scrollLeft ?? 0;
      content.dispatchEvent(new Event("scroll"));
    };
    restore();
    // Deferred searches and virtual rows can settle after the navigation commit.
    const observer = new ResizeObserver(restore);
    const stage = content.querySelector(".content-page-stage");
    if (stage) observer.observe(stage);
    const stop = () => observer.disconnect();
    const interrupt = () => {
      scrollRestoration.current.interrupted = true;
      stop();
    };
    const timer = window.setTimeout(stop, startupLoading ? 20_000 : 1500);
    content.addEventListener("pointerdown", interrupt, { passive: true, once: true });
    content.addEventListener("wheel", interrupt, { passive: true, once: true });
    content.addEventListener("touchstart", interrupt, { passive: true, once: true });
    return () => {
      stop();
      window.clearTimeout(timer);
      content.removeEventListener("pointerdown", interrupt);
      content.removeEventListener("wheel", interrupt);
      content.removeEventListener("touchstart", interrupt);
    };
  }, [history.index, startupLoading]);
  useEffect(() => {
    const content = contentScrollRef.current;
    let timer: number | undefined;
    const persist = () => {
      window.clearTimeout(timer);
      saveStoredData("launch-view", JSON.stringify({
        page, mobileTab, search, inlineSearch, searchOpen, playlistSearchOpen, sortBy,
        scrollTop: startupLoading && !scrollRestoration.current.interrupted
          ? navigationViews.current.get(history.index)?.scrollTop ?? 0 : content?.scrollTop ?? 0,
        scrollLeft: startupLoading && !scrollRestoration.current.interrupted
          ? navigationViews.current.get(history.index)?.scrollLeft ?? 0 : content?.scrollLeft ?? 0,
      }));
    };
    const onScroll = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(persist, 300);
    };
    const onVisibility = () => { if (document.visibilityState === "hidden") persist(); };
    onScroll();
    content?.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", persist);
    return () => {
      window.clearTimeout(timer);
      content?.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", persist);
    };
  }, [page, mobileTab, search, inlineSearch, searchOpen, playlistSearchOpen, sortBy, startupLoading, history.index]);
  useEffect(() => {
    setLyricsOpen(false);
    setMobileLyricsExpanded(false);
    setMobilePlayerLyricsOpen(false);
    setFullModeLyrics(false);
    setFullModeSplitLyrics(false);
  }, [
    history.index,
    page.section,
    page.detail?.kind,
    page.detail?.key,
    mobileTab,
  ]);

  function enrichYoutubeLyrics(
    query: string,
    offset: number,
    results: YoutubeSearchResult[],
  ) {
    if (
      !results.length ||
      results.every((result) => result.hasLyrics || result.isPlaylist)
    )
      return;
    const cacheKey = query.toLocaleLowerCase();
    const probeKey = `${cacheKey}:${offset}:${results.length}`;
    if (youtubeLyricsProbes.current.has(probeKey)) return;
    youtubeLyricsProbes.current.add(probeKey);
    void api
      .youtubeSearch(query, results.length, offset, true)
      .then((details) => {
        const idsWithLyrics = new Set(
          details
            .filter((result) => result.hasLyrics)
            .map((result) => result.id),
        );
        if (!idsWithLyrics.size) return;
        const update = (items: YoutubeSearchResult[]) =>
          items.map((result) =>
            idsWithLyrics.has(result.id) && !result.hasLyrics
              ? { ...result, hasLyrics: true }
              : result,
          );
        setYoutubeResults(update);
        setGlobalYoutubeResults(update);
        const cached = youtubeSearchCache.current.get(cacheKey);
        if (cached)
          youtubeSearchCache.current.set(cacheKey, {
            ...cached,
            results: update(cached.results),
          });
      })
      .catch(() => {
        /* Search results remain usable if caption details cannot load. */
      })
      .finally(() => {
        youtubeLyricsProbes.current.delete(probeKey);
      });
  }
  useLayoutEffect(() => {
    if (!menu || isAndroid) return;
    const menuElement = trackMenuRef.current;
    if (!menuElement) return;
    const menuTop = Math.max(
      8,
      Math.min(menu.y, window.innerHeight - menuElement.offsetHeight - 8),
    );
    menuElement.style.top = `${menuTop}px`;
    const submenu = playlistSubmenuRef.current;
    if (!submenu || submenu.classList.contains("submenu-inline")) return;
    const bounds = submenu.getBoundingClientRect();
    const adjustment =
      bounds.bottom > window.innerHeight - 8
        ? window.innerHeight - 8 - bounds.bottom
        : bounds.top < 8
          ? 8 - bounds.top
          : 0;
    submenu.style.transform = `translateY(${adjustment}px)`;
  }, [menu, playlistSubmenu, isAndroid]);
  useEffect(() => {
    if (!menu || isAndroid) return;
    const closeOnResize = () => setMenu(null);
    window.addEventListener("resize", closeOnResize);
    return () => window.removeEventListener("resize", closeOnResize);
  }, [menu, isAndroid]);
  const clearableYoutubeDownloads = youtubeDownloads.some(
    isFinishedYoutubeDownload,
  );
  const activeYoutubeDownloadCount = youtubeDownloads.filter(
    (item) => item.status === "queued" || item.status === "downloading",
  ).length;
  const hasActiveYoutubeDownloads = activeYoutubeDownloadCount > 0;
  const mobileDownloadBadgeCount = Math.max(
    activeYoutubeDownloadCount,
    unseenDownloadIds.length,
  );
  const selectedPlaylist =
    page.detail?.kind === "playlist"
      ? playlists.find((item) => item.id === page.detail?.key)
      : undefined;
  const addSongsSearchTerm = addSongsSearch.trim().toLocaleLowerCase();
  const youtubePlaylist = playlists.find(
    (item) => item.name.trim().toLocaleLowerCase() === "youtube",
  );
  const isYoutubePlaylist =
    selectedPlaylist?.name.trim().toLocaleLowerCase() === "youtube";

  const folderYoutubeSearch = useYoutubeSearch({
    query: youtubeQuery,
    enabled: isYoutubePlaylist,
    online: browserOnline,
    cache: youtubeSearchCache,
    initialLimit: youtubeFolderInitialResultLimit,
    pageSize: youtubeSearchPageSize,
    minimumQueryLength: 1,
    debounceMs: 500,
    offlineMessage: "YouTube search needs an internet connection.",
    requestErrorMessage: "Couldn't search YouTube. Try again.",
    onEnrich: enrichYoutubeLyrics,
    onLoadMoreError: () =>
      setMessage("Couldn't load more YouTube results. Try again."),
  });
  const globalSearchActive = isAndroid ? mobileTab === "search" : searchOpen;
  const globalYoutubeSearch = useYoutubeSearch({
    query: search,
    enabled: globalSearchActive && isTauri() && globalYoutubeSearchEnabled,
    online: browserOnline,
    cache: youtubeSearchCache,
    initialLimit: youtubeGlobalInitialResultLimit,
    pageSize: youtubeSearchPageSize,
    minimumQueryLength: 2,
    debounceMs: 450,
    offlineMessage:
      "YouTube search is unavailable offline. Your local matches are still shown.",
    requestErrorMessage:
      "YouTube search couldn't load. Check your connection and try again.",
    onEnrich: enrichYoutubeLyrics,
    onLoadMoreError: () =>
      setMessage("Couldn't load more YouTube results. Try again."),
  });
  const youtubeResults = folderYoutubeSearch.results;
  const setYoutubeResults = folderYoutubeSearch.setResults;
  const youtubeSearching = folderYoutubeSearch.searching;
  const youtubeSearchError = folderYoutubeSearch.error;
  const youtubeVisibleLimit = folderYoutubeSearch.visibleLimit;
  const youtubeHasMore = folderYoutubeSearch.hasMore;
  const youtubeLoadingMore = folderYoutubeSearch.loadingMore;
  const globalYoutubeResults = globalYoutubeSearch.results;
  const setGlobalYoutubeResults = globalYoutubeSearch.setResults;
  const globalYoutubeSearching = globalYoutubeSearch.searching;
  const globalYoutubeError = globalYoutubeSearch.error;
  const globalYoutubeVisibleLimit = globalYoutubeSearch.visibleLimit;
  const globalYoutubeHasMore = globalYoutubeSearch.hasMore;
  const globalYoutubeLoadingMore = globalYoutubeSearch.loadingMore;

  function saveNavigationView() {
    navigationViews.current.set(history.index, {
      mobileTab, search, inlineSearch, searchOpen, playlistSearchOpen, sortBy,
      scrollTop: contentScrollRef.current?.scrollTop ?? 0,
      scrollLeft: contentScrollRef.current?.scrollLeft ?? 0,
    });
  }
  function closeNavigationMenus() {
    setMenu(null);
    setAppMenu(false);
    setSortMenuOpen(false);
    setPlaylistActionsOpen(false);
  }
  function navigate(next: Page, nextTab: typeof mobileTab = "home") {
    if (sharedPreview) closeSharedPreview();
    if (JSON.stringify(page) === JSON.stringify(next) && mobileTab === nextTab) return;
    saveNavigationView();
    for (const index of navigationViews.current.keys()) {
      if (index > history.index) navigationViews.current.delete(index);
    }
    setHistory((prior) => ({
      entries: [...prior.entries.slice(0, prior.index + 1), next],
      index: prior.index + 1,
    }));
    restoreMobileTab(nextTab);
    setSearch("");
    setInlineSearch("");
    setPlaylistSearchOpen(false);
    setSearchOpen(false);
    closeNavigationMenus();
  }
  function setMobileTab(nextTab: typeof mobileTab) {
    navigationActions.current.navigate({ section: "Home" }, nextTab);
  }
  function travel(delta: number) {
    const index = Math.max(0, Math.min(history.entries.length - 1, history.index + delta));
    if (index === history.index) return;
    saveNavigationView();
    const view = navigationViews.current.get(index);
    restoreMobileTab(view?.mobileTab ?? "home");
    setSearch(view?.search ?? "");
    setInlineSearch(view?.inlineSearch ?? "");
    setSearchOpen(view?.searchOpen ?? false);
    setPlaylistSearchOpen(view?.playlistSearchOpen ?? false);
    if (view) setSortBy(view.sortBy);
    setHistory((prior) => ({ ...prior, index }));
    closeNavigationMenus();
  }
  const navigationActions = useRef({ navigate, travel });
  navigationActions.current = { navigate, travel };
  const run = useCallback(async (action: () => Promise<unknown>) => {
    try {
      await action();
      setPlayer(await api.state());
      setMessage("");
    } catch (error) {
      setMessage(String(error));
    }
  }, []);
  const runQueueMotion = useCallback(
    async (action: () => Promise<unknown>) => {
      queueMotionPending.current = true;
      await run(action);
    },
    [run],
  );
  useLayoutEffect(() => {
    const entries = Array.from(
      document.querySelectorAll<HTMLElement>("[data-queue-motion]"),
    );
    const previous = queueLayoutRef.current;
    const next = new Map<string, DOMRect>();
    const shouldAnimate =
      queueMotionPending.current &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    entries.forEach((element, index) => {
      const key = `${element.dataset.queueSurface}:${element.dataset.queueMotion}`;
      const rect = element.getBoundingClientRect();
      const before = previous.get(key);
      next.set(key, rect);
      const distance = before ? before.top - rect.top : 0;
      if (!shouldAnimate || Math.abs(distance) < 1) return;
      // Lower cards start first, reading as a stack settling from bottom up.
      const fromBottom = entries.length - index - 1;
      element.animate(
        [
          {
            transform: `translate3d(0, ${distance + 9}px, 0) rotate(${distance > 0 ? -0.45 : 0.45}deg) scale(1.018)`,
            boxShadow: "0 12px 22px rgba(0, 0, 0, 0.22)",
          },
          {
            transform: "translate3d(0, 0, 0) rotate(0deg) scale(1)",
            boxShadow: "0 0 0 rgba(0, 0, 0, 0)",
          },
        ],
        {
          duration: 260,
          delay: fromBottom * 22,
          easing: "cubic-bezier(0.23, 1, 0.32, 1)",
          fill: "both",
        },
      );
    });
    queueLayoutRef.current = next;
    queueMotionPending.current = false;
  }, [player.queue]);
  /**
   * Shuffle has two readers — the transport controls and each collection's own
   * toggle — so every flip writes the native result back to the collection that
   * owns the queue. Otherwise the remembered preference reapplies itself the
   * next time that collection starts and shuffle appears to turn itself on.
   */
  const toggleShuffle = useCallback(async () => {
    try {
      await api.shuffle();
      const state = await api.state();
      latestPlayerSnapshot.current = state;
      setPlayer(state);
      const source = playbackSourceRef.current;
      if (source && state.currentTrackId !== null)
        setCollectionShuffle((prior) =>
          prior[source] === state.shuffle
            ? prior
            : { ...prior, [source]: state.shuffle },
        );
      setMessage("");
    } catch (error) {
      setMessage(String(error));
    }
  }, []);
  function openMetadataEditor(track: Track) {
    setMenu(null);
    setMetadataTrack(track);
    setMetadataSheetDragY(0);
    setMetadataSheetDragging(false);
    setMetadataDraft({
      title: track.title,
      artist: track.artist,
      album: track.album,
      releaseDate: track.releaseDate,
    });
    setMetadataError("");
  }
  async function saveMetadata() {
    if (!metadataTrack || metadataSaving) return;
    setMetadataSaving(true);
    setMetadataError("");
    try {
      const updated = await api.updateTrackMetadata(
        metadataTrack.id,
        metadataDraft,
      );
      setTracks((prior) =>
        prior.map((track) =>
          track.id === updated.track.id ? updated.track : track,
        ),
      );
      setMetadataTrack(null);
      if (updated.savedToFile) showToast("Metadata saved to the song file.");
      else
        setMessage(
          `Metadata saved in MichoPlay. The song file was not changed: ${updated.writeError || "Android denied write access."}`,
        );
    } catch (error) {
      setMetadataError(String(error));
    } finally {
      setMetadataSaving(false);
    }
  }
  useEffect(() => {
    if (player.volume > 0) lastAudibleVolume.current = player.volume;
  }, [player.volume]);
  function setVolume(volume: number) {
    saveStoredData("volume", JSON.stringify(volume));
    void run(() => api.volume(volume));
  }
  function toggleMute() {
    const volume = player.volume > 0 ? 0 : lastAudibleVolume.current;
    setVolume(volume);
  }
  async function commitSeek(positionMs: number) {
    const version = ++seekCommitVersion.current;
    if (seekCommitTimer.current !== null) {
      window.clearTimeout(seekCommitTimer.current);
      seekCommitTimer.current = null;
    }
    const target = Math.max(0, Math.min(player.durationMs, positionMs));
    setSeekPreviewMs(target);
    try {
      await api.seek(target);
      setPlayer(await api.state());
      setMessage("");
    } catch (error) {
      setMessage(String(error));
    } finally {
      if (seekCommitVersion.current === version) setSeekPreviewMs(null);
    }
  }
  function previewSeek(positionMs: number) {
    const target = Math.max(0, Math.min(player.durationMs, positionMs));
    setSeekPreviewMs(target);
    if (seekCommitTimer.current !== null)
      window.clearTimeout(seekCommitTimer.current);
    seekCommitTimer.current = window.setTimeout(() => {
      seekCommitTimer.current = null;
      void commitSeek(target);
    }, 180);
  }
  function toggleFullMode() {
    if (fullMode) {
      setFullMode(false);
      if (document.fullscreenElement)
        void document.exitFullscreen().catch(() => {});
      return;
    }
    setFullMode(true);
    if (document.documentElement.requestFullscreen)
      void document.documentElement.requestFullscreen().catch(() => {});
  }
  const refresh = useCallback(
    async (folders: string[] = roots) => {
      if (!isTauri()) {
        setMessage("Open the desktop app to load local music.");
        return;
      }
      setScanning(true);
      setMessage("");
      try {
        // Asking for a refresh means "check the disk", never "trust the cache".
        const scanned = await api.refresh(folders, true);
        setTracks(scanned);
        setPlayer(await api.state());
        if (youtubeDirectory && folders.includes(youtubeDirectory))
          setYoutubeFolderScanned(true);
      } catch (error) {
        setMessage(String(error));
      } finally {
        setScanning(false);
      }
    },
    [roots, youtubeDirectory],
  );
  const performYoutubeLibrarySync = useCallback(async () => {
    if (!isTauri() || !youtubeDirectory) return [];
    const nextRoots = [...new Set([...roots, youtubeDirectory])];
    const knownIds = new Set(
      tracks
        .filter((track) => track.rootPath === youtubeDirectory)
        .map((track) => track.id),
    );
    setScanning(true);
    try {
      const scanned = await api.refresh(nextRoots);
      setRoots(nextRoots);
      setTracks(scanned);
      setPlayer(await api.state());
      setYoutubeFolderScanned(true);
      if (backendUser && backendSettings?.cloud_sync_enabled) {
        try {
          await syncBackendLibrary(backendUser, backendSettings, scanned);
        } catch {
          showToast("The download is on your device, but cloud playlists could not refresh. Sync your library to update them.");
        }
      }
      const newIds = scanned
        .filter(
          (track) =>
            track.rootPath === youtubeDirectory && !knownIds.has(track.id),
        )
        .map((track) => track.id);
      if (newIds.length)
        showToast(
          `Saved ${newIds.length} ${newIds.length === 1 ? "song" : "songs"} to Music/MichoPlay`,
        );
      return scanned;
    } catch (error) {
      setMessage(String(error));
      return [];
    } finally {
      setScanning(false);
    }
  }, [youtubeDirectory, roots, tracks, backendUser, backendSettings]);
  const syncYoutubeLibrary = useCallback(() => {
    if (!youtubeLibrarySyncInFlight.current) {
      youtubeLibrarySyncInFlight.current = performYoutubeLibrarySync().finally(
        () => {
          youtubeLibrarySyncInFlight.current = null;
        },
      );
    }
    return youtubeLibrarySyncInFlight.current;
  }, [performYoutubeLibrarySync]);
  const latestYoutubeLibrarySync = useRef(syncYoutubeLibrary);
  latestYoutubeLibrarySync.current = syncYoutubeLibrary;

  useEffect(() => {
    if (!youtubeDirectory || !youtubeFolderScanned) return;
    const folderTrackIds = tracks
      .filter((track) => track.rootPath === youtubeDirectory)
      .map((track) => track.id);
    setPlaylists((prior) => {
      const existing = prior.find(
        (item) => item.name.trim().toLocaleLowerCase() === "youtube",
      );
      if (!existing)
        return [
          {
            id: "michoplay-youtube",
            name: "YouTube",
            trackIds: folderTrackIds,
          },
          ...prior,
        ];
      if (
        existing.trackIds.length === folderTrackIds.length &&
        existing.trackIds.every((id, index) => id === folderTrackIds[index])
      )
        return prior;
      return prior.map((item) =>
        item.id === existing.id ? { ...item, trackIds: folderTrackIds } : item,
      );
    });
  }, [tracks, youtubeDirectory, youtubeFolderScanned]);
  useEffect(() => {
    void getVersion()
      .then(setAppVersion)
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!availableUpdate || deferredUpdatePrompt === availableUpdate) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDeferredUpdatePrompt(availableUpdate);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [availableUpdate, deferredUpdatePrompt]);
  useEffect(() => {
    if (!isTauri() || !appVersion) return;
    let active = true;
    let controller: AbortController | undefined;
    let requestId = 0;
    const checkForUpdate = async () => {
      if (!active || !navigator.onLine) return;
      controller?.abort();
      const requestController = new AbortController();
      controller = requestController;
      const currentRequest = ++requestId;
      const timeout = window.setTimeout(() => requestController.abort(), 8000);
      try {
        const response = await fetch(latestReleaseApiUrl, {
          headers: { Accept: "application/vnd.github+json" },
          signal: requestController.signal,
        });
        if (!response.ok) return;
        const release: unknown = await response.json();
        if (!active || currentRequest !== requestId) return;
        if (!release || typeof release !== "object" || !("tag_name" in release))
          return;
        const tag = (release as { tag_name?: unknown }).tag_name;
        if (typeof tag !== "string") return;
        const latestVersion = tag.trim().replace(/^v/i, "");
        if (!isNewerVersion(latestVersion, appVersion)) {
          setAvailableUpdate(null);
          return;
        }
        setAvailableUpdate(latestVersion);
      } catch {
        // Update checks are optional; stay quiet when offline or GitHub is unavailable.
      } finally {
        window.clearTimeout(timeout);
      }
    };
    const onOnline = () => {
      void checkForUpdate();
    };
    void checkForUpdate();
    const interval = window.setInterval(
      () => {
        void checkForUpdate();
      },
      12 * 60 * 60 * 1000,
    );
    window.addEventListener("online", onOnline);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(interval);
      window.removeEventListener("online", onOnline);
    };
  }, [appVersion]);
  useEffect(() => {
    if (!isTauri()) return;
    void api.volume(stored("volume", defaultVolume()));
    void api.autoplay(stored("autoplay", true));
    void api.equalizer(equalizerBands, equalizerEnabled);
    // Restore library and playback preferences once on launch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!isAndroid) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void addPluginListener<{ kind: string; value?: number; enabled?: boolean; bands?: number[] }>("michoplay-media", "native-player-control", (payload) => {
      if (payload.kind === "volume" && typeof payload.value === "number") {
        const volume = Math.max(0, Math.min(1, payload.value));
        saveStoredData("volume", JSON.stringify(volume));
        void run(() => api.volume(volume));
      } else if (payload.kind === "equalizer-enabled" && typeof payload.enabled === "boolean") {
        equalizerEnabledRef.current = payload.enabled;
        setEqualizerEnabled(payload.enabled);
        saveStoredData("equalizer-enabled", JSON.stringify(payload.enabled));
        void run(() => api.equalizer(equalizerBandsRef.current, payload.enabled!));
      } else if (payload.kind === "equalizer-bands" && Array.isArray(payload.bands)) {
        const bands = Array.from({ length: 6 }, (_, index) => Math.max(-12, Math.min(12, Number(payload.bands?.[index] ?? 0))));
        equalizerBandsRef.current = bands;
        setEqualizerBands(bands);
        saveStoredData("equalizer-bands", JSON.stringify(bands));
        void run(() => api.equalizer(bands, equalizerEnabledRef.current));
      }
    }).then((listener) => {
      const dispose = () => { void listener.unregister(); };
      if (active) unlisten = dispose; else dispose();
    }).catch((error) => setMessage(String(error)));
    return () => { active = false; unlisten?.(); };
  }, [isAndroid]);
  useEffect(() => {
    if (!isTauri()) {
      setStartupLoading(false);
      return;
    }
    let active = true;
    setStartupPhase("Loading saved songs…");
    // Native cache hydration installs metadata before the scan or playback restore runs.
    void cachedTracksRequest.then(async (cached) => {
      if (!active) return;
      setTracks(cached);
      setStartupLoading(false);
      const [directory, savedRoots, discoveredRoots] = await Promise.all([
        api.youtubeMusicDirectory().catch((error) => {
          if (active) setMessage(String(error));
          return "";
        }),
        api.librarySavedRoots().catch(() => []),
        isAndroid ? api.discoverMusicFolders().catch((error) => {
          if (active) setMessage(String(error));
          return [];
        }) : Promise.resolve([]),
      ]);
      if (!active) return;
      setYoutubeDirectory(directory);
      setYoutubeFolderScanned(false);
      const nextRoots = [...new Set([
        ...(savedRoots.length ? savedRoots : roots),
        ...discoveredRoots,
        ...(directory ? [directory] : []),
      ])];
      setRoots(nextRoots);
      setPlaylists((prior) =>
        prior.some((item) => item.name.trim().toLocaleLowerCase() === "youtube")
          ? prior
          : [{ id: "michoplay-youtube", name: "YouTube", trackIds: [] }, ...prior],
      );
      if (!nextRoots.length) return;
      const scanned = await api.refresh(nextRoots);
      if (!active) return;
      setTracks(scanned);
      window.dispatchEvent(new Event("michoplay-library-refreshed"));
      setYoutubeFolderScanned(Boolean(directory));
    }).catch((error) => {
      if (active) setMessage(String(error));
    }).finally(() => {
      if (active) {
        setStartupLoading(false);
        setStartupScanning(false);
      }
    });
    return () => {
      active = false;
    };
  }, [isAndroid]);
  useEffect(() => {
    if (!startupLoading) return;
    const timeout = window.setTimeout(() => {
      setStartupLoading(false);
      setMessage("The library is still loading in the background.");
    }, 20_000);
    return () => window.clearTimeout(timeout);
  }, [startupLoading]);
  useEffect(() => {
    if (!downloadFeedback) return;
    const timeout = window.setTimeout(() => {
      setDownloadFeedback((current) =>
        current?.key === downloadFeedback.key ? null : current,
      );
    }, 2200);
    return () => window.clearTimeout(timeout);
  }, [downloadFeedback]);
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    let libraryRefreshTimer: number | undefined;
    let libraryRefreshRunning = false;
    let libraryRefreshPending = false;
    const completedPaths = new Set<string>();
    const refreshCompleted = async () => {
      libraryRefreshTimer = undefined;
      if (!active || libraryRefreshRunning || !libraryRefreshPending) return;
      libraryRefreshRunning = true;
      libraryRefreshPending = false;
      const paths = [...completedPaths];
      completedPaths.clear();
      try {
        if (isAndroid && paths.length)
          await api.embedDownloadedLyrics(paths).catch(() => {});
        if (active) await latestYoutubeLibrarySync.current();
      } finally {
        libraryRefreshRunning = false;
        if (active && libraryRefreshPending)
          libraryRefreshTimer = window.setTimeout(
            () => void refreshCompleted(),
            1000,
          );
      }
    };
    const applyDownloads = (incoming: YoutubeDownload[]) => {
      if (!active) return;
      const items = newestDownloadsFirst(incoming);
      const previous = latestYoutubeDownloads.current;
      latestYoutubeDownloads.current = items;
      const version = ++youtubeDownloadsVersion.current;
      const progressOnly =
        previous.length === items.length &&
        items.every(
          (item, index) =>
            item.id === previous[index].id &&
            item.status === previous[index].status &&
            item.phase === previous[index].phase,
        );
      const update = () =>
        setYoutubeDownloads((prior) =>
          version === youtubeDownloadsVersion.current &&
          !sameYoutubeDownloads(prior, items)
            ? items
            : prior,
        );
      if (progressOnly) startTransition(update);
      else update();
      const settledUrls = new Set(
        items
          .filter(
            (item) => item.status === "failed" || item.status === "cancelled",
          )
          .map((item) => item.url),
      );
      if (settledUrls.size)
        setGlobalYoutubeDownloadRequested((prior) => {
          const next = prior.filter((url) => !settledUrls.has(url));
          return next.length === prior.length ? prior : next;
        });
      const newlyCompletedIds = items
        .filter(
          (item) =>
            item.status === "completed" &&
            !completedYoutubeDownloads.current.has(item.id),
        )
        .map((item) => item.id);
      items
        .filter((item) => item.status === "completed")
        .forEach((item) => completedYoutubeDownloads.current.add(item.id));
      if (newlyCompletedIds.length) {
        const completedIds = new Set(newlyCompletedIds);
        items
          .filter((item) => completedIds.has(item.id))
          .forEach((item) => {
            (item.filePaths ?? []).forEach((path) => completedPaths.add(path));
          });
        libraryRefreshPending = true;
        if (libraryRefreshTimer === undefined && !libraryRefreshRunning)
          libraryRefreshTimer = window.setTimeout(
            () => void refreshCompleted(),
            1000,
          );
      }
    };
    const initialVersion = youtubeDownloadsVersion.current;
    void api
      .youtubeDownloadsState()
      .then((incoming) => {
        const items = newestDownloadsFirst(incoming);
        if (!active || initialVersion !== youtubeDownloadsVersion.current)
          return;
        latestYoutubeDownloads.current = items;
        setYoutubeDownloads((prior) =>
          sameYoutubeDownloads(prior, items) ? prior : items,
        );
        completedYoutubeDownloads.current = new Set(
          items
            .filter((item) => item.status === "completed")
            .map((item) => item.id),
        );
      })
      .catch(() => {});
    let poll: number | undefined;
    if (isAndroid && hasActiveYoutubeDownloads) {
      const refresh = async () => {
        try {
          applyDownloads(await api.youtubeDownloadsState());
        } catch {
          /* Keep the latest download state until the bridge responds. */
        }
        if (active && hasActiveYoutubeDownloads)
          poll = window.setTimeout(() => {
            void refresh();
          }, 2500);
      };
      poll = window.setTimeout(() => {
        void refresh();
      }, 1200);
    }
    if (isAndroid) {
      void addPluginListener<{ items: YoutubeDownload[] }>(
        "michoplay-media",
        "youtube-downloads-updated",
        ({ items }) => {
          if (active && Array.isArray(items)) void applyDownloads(items);
        },
      )
        .then((listener) => {
          if (active)
            unlisten = () => {
              void listener.unregister();
            };
          else void listener.unregister();
        })
        .catch(() => {});
    } else {
      void listen<YoutubeDownload[]>(
        "youtube-downloads-updated",
        ({ payload }) => applyDownloads(payload),
      ).then((dispose) => {
        if (active) unlisten = dispose;
        else dispose();
      });
    }
    return () => {
      active = false;
      if (poll !== undefined) window.clearTimeout(poll);
      if (libraryRefreshTimer !== undefined)
        window.clearTimeout(libraryRefreshTimer);
      // A navigation/subscription change must not lose a pending library sync.
      if (libraryRefreshPending) void latestYoutubeLibrarySync.current();
      unlisten?.();
    };
  }, [isAndroid, hasActiveYoutubeDownloads]);
  useEffect(() => {
    const update = () => setBrowserOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    const openDesktopFiles = async (paths: string[]) => {
      if (!paths.length || !active) return;
      setScanning(true);
      setMessage("");
      try {
        const scanned = await api.openAudioFiles(paths);
        if (!active) return;
        playbackSourceRef.current = null;
        setPlaybackSource(null);
        setTracks(scanned);
        setPlayer(await api.state());
        const folders = paths.map((path) => path.replace(/[\\/][^\\/]+$/, ""));
        setRoots((prior) => [...new Set([...prior, ...folders])]);
        setMessage("");
      } catch (error) {
        if (active) setMessage(String(error));
      } finally {
        if (active) setScanning(false);
      }
    };
    const drainDesktopFiles = () =>
      api
        .takePendingAudioOpens()
        .then((paths) => openDesktopFiles(paths))
        .catch((error) => setMessage(String(error)));
    void listen("open-audio-files-ready", () => {
      void drainDesktopFiles();
    }).then((stop) => {
      unlisten = stop;
      if (!isAndroid) void drainDesktopFiles();
      else
        void api
          .takeOpenedAudio()
          .then((paths) => {
            if (paths.length && active) void openDesktopFiles(paths);
          })
          .catch((error) => setMessage(String(error)));
    });
    return () => {
      active = false;
      unlisten?.();
    };
    // The file-open bridge should only be installed once per app launch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.closest(
          "input, textarea, select, [contenteditable='true'], [role='dialog'], button, a",
        )
      )
        return;
      const key = event.key.toLowerCase();
      const modified = event.ctrlKey || event.metaKey;
      if (modified && !event.altKey && !event.shiftKey && key === "arrowleft") {
        event.preventDefault();
        if (tracks.length) void run(api.previous);
      } else if (
        modified &&
        !event.altKey &&
        !event.shiftKey &&
        key === "arrowright"
      ) {
        event.preventDefault();
        if (tracks.length) void run(api.next);
      } else if (modified && !event.altKey && event.shiftKey && key === "s") {
        event.preventDefault();
        if (tracks.length) void toggleShuffle();
      } else if (modified && !event.altKey && !event.shiftKey && key === "r") {
        event.preventDefault();
        if (tracks.length) void run(api.repeat);
      } else if (modified && !event.altKey && !event.shiftKey && key === "k") {
        event.preventDefault();
        setSearchOpen(true);
        document.querySelector<HTMLInputElement>(".search-box input")?.focus();
      } else if (
        !modified &&
        !event.altKey &&
        !event.shiftKey &&
        event.code === "Space"
      ) {
        event.preventDefault();
        if (player.currentTrackId !== null) void run(api.toggle);
      } else if (
        !modified &&
        !event.altKey &&
        !event.shiftKey &&
        (key === "arrowleft" || key === "arrowright")
      ) {
        if (player.currentTrackId === null || !player.durationMs) return;
        event.preventDefault();
        const offset = key === "arrowleft" ? -5000 : 5000;
        void run(() =>
          api.seek(
            Math.max(
              0,
              Math.min(player.durationMs, player.positionMs + offset),
            ),
          ),
        );
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    player.currentTrackId,
    player.durationMs,
    player.positionMs,
    run,
    tracks.length,
  ]);
  useEffect(() => {
    if (isAndroid) return;
    const blockRestrictedShortcuts = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const modified = event.ctrlKey || event.metaKey;
      const openDevtools =
        key === "f12" ||
        (modified && event.shiftKey && ["i", "j", "c", "k"].includes(key)) ||
        (event.metaKey && event.altKey && ["i", "j", "c"].includes(key));
      if (openDevtools) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener("keydown", blockRestrictedShortcuts, true);
    return () => {
      window.removeEventListener("keydown", blockRestrictedShortcuts, true);
    };
  }, [isAndroid]);
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    let polling = false;
    const savePlaybackSession = (state: PlayerSnapshot) => {
      const queue =
        state.currentTrackId === null
          ? state.queue
          : [state.currentTrackId, ...state.queue];
      saveStoredData(
        "playback-session",
        JSON.stringify({
          sourceId: playbackSourceRef.current,
          currentTrackId: state.currentTrackId,
          queue,
          positionMs: state.positionMs,
          isPlaying: state.isPlaying,
        } satisfies SavedPlaybackSession),
      );
    };
    const flushPlaybackSession = () => {
      if (!playbackRestoreComplete.current || tracksRef.current.length === 0) return;
      savePlaybackSession(latestPlayerSnapshot.current);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushPlaybackSession();
      else void tick();
    };
    window.addEventListener("pagehide", flushPlaybackSession);
    document.addEventListener("visibilitychange", onVisibilityChange);
    const tick = async () => {
      if (!active || polling || document.hidden) return;
      polling = true;
      try {
        let state = await api.state();
        if (!active) return;
        if (!playbackRestoreStarted.current && tracksRef.current.length > 0) {
          playbackRestoreStarted.current = true;
          const saved = stored<SavedPlaybackSession | null>(
            "playback-session",
            null,
          );
          const currentTracks = tracksRef.current;
          const hiddenSet = new Set(hiddenTrackIdsRef.current);
          const available = new Set(
            currentTracks
              .filter((track) => !hiddenSet.has(track.id))
              .map((track) => track.id),
          );
          const queue = [
            ...new Set((saved?.queue ?? []).filter((id) => available.has(id))),
          ];
          if (state.currentTrackId === null && queue.length > 0 && saved) {
            const startId =
              saved.currentTrackId !== null &&
              queue.includes(saved.currentTrackId)
                ? saved.currentTrackId
                : null;
            if (startId === null) {
              for (const id of [...queue].reverse()) await api.queueAdd(id);
            } else {
              await api.playCollection(queue, startId, Math.max(0, saved.positionMs || 0));
            }
            state = await api.state();
          }
          playbackRestoreComplete.current = true;
        }
        if (!active) return;
        latestPlayerSnapshot.current = state;
        setPlayer(previous => samePlayerSnapshot(previous, state) ? previous : state);
        const now = Date.now();
        if (
          playbackRestoreComplete.current &&
          now - lastPlaybackSaveAt.current >= 5000
        ) {
          lastPlaybackSaveAt.current = now;
          savePlaybackSession(state);
        }
      } catch {
        if (!playbackRestoreComplete.current)
          playbackRestoreStarted.current = false;
        /* The player can become available after the library loads. */
      } finally {
        polling = false;
      }
    };
    tick();
    const timer = window.setInterval(tick, 400);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("pagehide", flushPlaybackSession);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);
  useEffect(() => {
    const lyricsVisible = lyricsOpen || fullModeLyrics || fullModeVisualizer || mobilePlayerLyricsOpen || mobileLyricsExpanded;
    if (!isTauri() || !lyricsVisible || !player.isPlaying) {
      setAudioAmplitude(0);
      return;
    }
    let active = true;
    const readAmplitude = () => {
      if (document.visibilityState !== "visible") return;
      void api.audioAmplitude().then((value) => {
        if (active) setAudioAmplitude(Math.max(0, Math.min(1, value)));
      }).catch(() => {
        if (active) setAudioAmplitude(0);
      });
    };
    readAmplitude();
    const timer = window.setInterval(readAmplitude, 50);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [fullModeLyrics, fullModeVisualizer, lyricsOpen, mobileLyricsExpanded, mobilePlayerLyricsOpen, player.isPlaying]);
  useEffect(() => {
    saveStoredData("library-roots", JSON.stringify(roots));
  }, [roots]);
  useEffect(() => {
    if (!sortMenuOpen) return;
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (
        event.target instanceof Element &&
        !event.target.closest(".sort-control")
      )
        setSortMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSortMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [sortMenuOpen]);
  useEffect(() => {
    saveStoredData("zoom-level", JSON.stringify(zoomLevel));
    saveStoredData("zoom-level-customized", "true");
    const applyZoom = () => {
      const scale = zoomLevel / 100;
      document.documentElement.style.setProperty("--app-zoom", String(scale));
      document.documentElement.style.setProperty(
        "--app-frame-width",
        `${window.innerWidth / scale}px`,
      );
      document.documentElement.style.setProperty(
        "--app-frame-height",
        `${window.innerHeight / scale}px`,
      );
      document.documentElement.style.setProperty(
        "--app-frame-min-height",
        `${500 / scale}px`,
      );
    };
    applyZoom();
    window.addEventListener("resize", applyZoom);
    return () => window.removeEventListener("resize", applyZoom);
  }, [zoomLevel]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']"))
        return;
      if (["-", "_", "Subtract", "NumpadSubtract"].includes(event.key)) {
        event.preventDefault();
        setZoomLevel((value) => normalizeZoom(value - 10));
      } else if (["+", "=", "Add", "NumpadAdd"].includes(event.key)) {
        event.preventDefault();
        setZoomLevel((value) => normalizeZoom(value + 10));
      } else if (event.key === "0") {
        event.preventDefault();
        setZoomLevel(isAndroid ? 120 : 100);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isAndroid]);
  useEffect(() => {
    saveStoredData("favorites", JSON.stringify(favorites));
  }, [favorites]);
  useEffect(() => {
    saveStoredData("hidden-tracks", JSON.stringify(hiddenTrackIds));
  }, [hiddenTrackIds]);
  useEffect(() => {
    saveStoredData("playlists", JSON.stringify(playlists));
  }, [playlists]);
  useEffect(() => {
    const snapshot = listeningHistory;
    const write = () => saveStoredData("listening-history", JSON.stringify(snapshot));
    const timer = window.setTimeout(write, 10_000);
    const flush = () => { window.clearTimeout(timer); write(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
      write();
    };
  }, [listeningHistory]);
  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    const handleUrl = (url: string) => {
      const callback = authCallbackFromUrl(url);
      if (callback) void completeBackendSignIn(callback.code, callback.flowId);
      else {
        const share = sharedLinkFromUrl(url);
        if (share) {
          openSharedLink(share);
          return;
        }
        try {
          const parsed = new URL(url);
          const error = parsed.searchParams.get("error");
          if (parsed.protocol === "michoplay:" && error) {
            const message = googleSignInErrorMessage(error);
            setBackendAuthError(message);
            setBackendAuthBusy(false);
            showToast(message);
          }
        } catch { /* Ignore unrelated deep links. */ }
      }
    };
    if (isTauri()) {
      void onOpenUrl((urls) => urls.forEach(handleUrl)).then((stop) => {
        if (active) unlisten = stop;
        else stop();
      }).catch(() => {});
      void getCurrentDeepLinks().then((urls) => urls?.forEach(handleUrl)).catch(() => {});
    }
    const expireSession = () => {
      if (!apiToken()) return;
      activateAccountLibrary(null);
      void clearBackendSession().catch(() => undefined);
      setBackendUser(null); setBackendSettings(null); setBackendLastSyncedAt(null);
      showToast("Your MichoPlay session expired. Sign in again to sync your saved changes.");
    };
    window.addEventListener("michoplay-session-expired", expireSession);
    const initialSessionToken = apiToken();
    if (initialSessionToken) {
      setBackendAuthBusy(true);
      void backend.user().then(async (user) => {
        if (!active || apiToken() !== initialSessionToken) return;
        activateAccountLibrary(user);
        const legacyEvents = stored<ListeningEvent[]>("pending-listening-events", []);
        if (legacyEvents.length) {
          const key = `account-${user.id}-listening-outbox`;
          saveStoredData(key, JSON.stringify([...stored<ListeningEvent[]>(key, []), ...legacyEvents]));
          saveStoredData("pending-listening-events", "[]");
        }
        setBackendUser(user);
        setBackendLastSyncedAt(stored(`backend-last-synced-${user.id}`, null));
        saveBackendUser(user);
        const [settings] = await Promise.all([
          backend.settings(),
          backend.registerDevice(deviceNameAndPlatform()),
        ]);
        if (!active || apiToken() !== initialSessionToken) return;
        setBackendSettings(settings);
        syncStateRef.current.backendSettings = settings;
        saveStoredData("backend-settings", JSON.stringify(settings));
        saveStoredData(`backend-settings-${user.id}`, JSON.stringify(settings));
        const aligned = await alignBackendTimezone(user, settings);
        await syncBackendLibrary(user, aligned);
        void flushListeningEvents();
      }).catch((error) => {
        if (!active || apiToken() !== initialSessionToken) return;
        if (error instanceof BackendError && error.status === 401) {
          void clearBackendSession().catch(() => undefined);
          activateAccountLibrary(null);
          setBackendUser(null);
          setBackendSettings(null);
          setCloudFavoriteIds({});
          saveStoredData("cloud-favorite-ids", "{}");
          cloudPlaylistSyncRef.current = {};
          setCloudPlaylistSync({});
          saveStoredData("cloud-playlist-sync", "{}");
          saveStoredData("backend-settings", "null");
          showToast("Your MichoPlay session expired. Sign in again.");
        }
      }).finally(() => {
        if (active) setBackendAuthBusy(false);
      });
    }
    return () => { active = false; unlisten?.(); window.removeEventListener("michoplay-session-expired", expireSession); };
  }, []);
  useEffect(() => {
    saveStoredData("recent-searches", JSON.stringify(recentSearches));
  }, [recentSearches]);
  useEffect(() => {
    if (!searchOpen) return;
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (
        event.target instanceof Element &&
        !event.target.closest(".global-search, .track-menu")
      )
        setSearchOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSearchOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [searchOpen]);
  useEffect(() => {
    const trackId = player.currentTrackId;
    if (trackId === null) {
      lastStartedTrack.current = null;
      return;
    }
    if (!player.isPlaying || lastStartedTrack.current === trackId) return;
    lastStartedTrack.current = trackId;
    setListeningHistory((prior) => {
      const now = Date.now();
      const current = tracks.find((track) => track.id === trackId);
      const existing = prior.find((entry) => entry.trackId === trackId);
      const entry: ListeningRecord = {
        trackId,
        lastPlayedAt: now,
        playCount: (existing?.playCount ?? 0) + 1,
        positionMs: 0,
        durationMs: current?.durationMs ?? existing?.durationMs ?? 0,
      };
      return [entry, ...prior.filter((item) => item.trackId !== trackId)].slice(
        0,
        500,
      );
    });
  }, [player.currentTrackId, player.isPlaying, tracks]);
  useEffect(() => {
    if (player.currentTrackId === null || player.positionMs < 1000) return;
    setListeningHistory((prior) => {
      const entry = prior.find(
        (item) => item.trackId === player.currentTrackId,
      );
      if (
        !entry ||
        (player.isPlaying &&
          Math.abs(player.positionMs - entry.positionMs) < 5000)
      )
        return prior;
      return prior.map((item) =>
        item.trackId === player.currentTrackId
          ? {
              ...item,
              positionMs: player.positionMs,
              durationMs: player.durationMs || item.durationMs,
            }
          : item,
      );
    });
  }, [
    player.currentTrackId,
    player.positionMs,
    player.durationMs,
    player.isPlaying,
  ]);
  useEffect(() => {
    saveStoredData("sidebar-width", JSON.stringify(sidebarWidth));
  }, [sidebarWidth]);
  useEffect(() => {
    saveStoredData("panel-width", JSON.stringify(panelWidth));
  }, [panelWidth]);
  useEffect(() => {
    saveStoredData("show-now-playing", JSON.stringify(showPanel));
  }, [showPanel]);
  useEffect(() => {
    saveStoredData(
      "keep-screen-awake-in-full-mode",
      JSON.stringify(keepScreenAwake),
    );
  }, [keepScreenAwake]);
  const screenShouldStayAwake =
    (fullMode && (keepScreenAwake || fullModeLyrics)) ||
    (!isAndroid && lyricsOpen) ||
    (isAndroid &&
      ((mobilePlayerOpen && mobilePlayerLyricsOpen) || mobileLyricsExpanded));
  useEffect(() => {
    let active = true;
    type WakeLockSentinelLike = {
      release: () => Promise<void>;
      addEventListener?: (type: "release", listener: () => void) => void;
    };
    type WakeLockNavigator = Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
    };
    const requestWakeLock = async () => {
      if (
        !screenShouldStayAwake ||
        document.visibilityState !== "visible" ||
        wakeLockRef.current
      )
        return;
      try {
        const wakeLock = await (
          navigator as WakeLockNavigator
        ).wakeLock?.request("screen");
        if (!wakeLock) return;
        if (!active) await wakeLock.release();
        else {
          wakeLockRef.current = wakeLock;
          wakeLock.addEventListener?.("release", () => {
            if (wakeLockRef.current === wakeLock) wakeLockRef.current = null;
          });
        }
      } catch {
        /* Screen wake lock is optional on unsupported desktop webviews. */
      }
    };
    const onVisibilityChange = () => {
      const visible = document.visibilityState === "visible";
      if (isAndroid)
        void api.screenAwake(screenShouldStayAwake && visible).catch(() => {});
      if (visible) void requestWakeLock();
      else {
        const lock = wakeLockRef.current;
        wakeLockRef.current = null;
        if (lock) void lock.release();
      }
    };
    const onFullscreenChange = () => {
      if (!document.fullscreenElement && fullMode) setFullMode(false);
    };
    if (isAndroid)
      void api.screenAwake(
        screenShouldStayAwake && document.visibilityState === "visible",
      ).catch(() => {});
    void requestWakeLock();
    document.addEventListener("visibilitychange", onVisibilityChange);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      const lock = wakeLockRef.current;
      wakeLockRef.current = null;
      if (lock) void lock.release();
      if (isAndroid) void api.screenAwake(false).catch(() => {});
    };
  }, [fullMode, isAndroid, screenShouldStayAwake]);
  useEffect(() => {
    saveStoredData("compact", JSON.stringify(compact));
  }, [compact]);
  useEffect(() => {
    saveStoredData("download-concurrency", JSON.stringify(downloadConcurrency));
    if (isTauri()) {
      void api
        .youtubeDownloadSetConcurrency(downloadConcurrency)
        .catch((error) => setMessage(String(error)));
    }
  }, [downloadConcurrency]);
  useEffect(() => {
    const close = (event: globalThis.PointerEvent) => {
      if (
        !(event.target as HTMLElement).closest(
          ".action-menu, .menu-trigger, .playlist-actions-trigger, .folder-detail-actions-trigger",
        )
      ) {
        setMenu(null);
        setAppMenu(false);
        setPlaylistActionsOpen(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileQueueOpen(false);
        setPlaylistPicker(null);
        setMenu(null);
        setAppMenu(false);
        setPlaylistActionsOpen(false);
        setDialog(null);
        if (!confirmationBusy) setConfirmation(null);
      }
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", escape);
    };
  }, [confirmationBusy]);

  const discoverBackRef = useRef<(() => boolean) | null>(null);
  const discoverForwardRef = useRef<(() => boolean) | null>(null);
  const [discoverNavigation, setDiscoverNavigation] = useState({ canGoBack: false, canGoForward: false });
  const backActionRef = useRef<() => void>(() => {});
  backActionRef.current = () => {
      const replay = document.querySelector<HTMLDialogElement>("dialog.replay-dialog[open]");
      if (replay) {
        replay.dispatchEvent(new Event("cancel", { cancelable: true }));
        return;
      }
      if (confirmationBusy) return;
      if (playlistPicker) { setPlaylistPicker(null); return; }
      if (mobileAboutOpen) { setMobileAboutOpen(false); return; }
      if (mobileLibraryActionsOpen) { setMobileLibraryActionsOpen(false); return; }
      if (metadataTrack) { if (!metadataSaving) setMetadataTrack(null); return; }
      if (mobileQueueOpen) {
        setMobileQueueOpen(false);
        return;
      }
      if (mobilePlayerOpen) {
        if (mobilePlayerLyricsOpen) { setMobilePlayerLyricsOpen(false); return; }
        setMobilePlayerOpen(false);
        return;
      }
      if (fullMode) {
        setFullMode(false);
        if (document.fullscreenElement)
          void document.exitFullscreen().catch(() => {});
        return;
      }
      if (
        dialog ||
        confirmation ||
        menu ||
        appMenu ||
        sortMenuOpen ||
        playlistActionsOpen
      ) {
        setDialog(null);
        setConfirmation(null);
        setMenu(null);
        setAppMenu(false);
        setSortMenuOpen(false);
        setPlaylistActionsOpen(false);
        return;
      }
      if (page.section === "Discover" && discoverBackRef.current?.()) return;
      if (history.index > 0) {
        travel(-1);
        return;
      }
      void api.backgroundApp().catch((error) => setMessage(String(error)));
  };
  useEffect(() => {
    if (!isAndroid) return;
    let disposed = false;
    let unregister: (() => void) | undefined;
    void onBackButtonPress(() => backActionRef.current())
      .then((listener) => {
        if (disposed) void listener.unregister();
        else unregister = () => { void listener.unregister(); };
      }).catch((error) => setMessage(String(error)));
    return () => { disposed = true; unregister?.(); };
  }, [isAndroid]);

  function mobileSheetStyle(sheet: string): CSSProperties {
    const active = mobileSheetDrag?.sheet === sheet;
    return {
      "--mobile-sheet-drag": active ? `${mobileSheetDrag.offset}px` : "0px",
      transition: active && mobileSheetDrag.dragging ? "none" : undefined,
    } as CSSProperties;
  }
  function beginMobileSheetDrag(
    event: ReactPointerEvent<HTMLElement>,
    sheet: string,
  ) {
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest("input, select, textarea, [role=slider], .mobile-sheet-handle")
    ) return;
    const now = performance.now();
    mobileSheetDragState.current = {
      sheet,
      startY: event.clientY,
      lastY: event.clientY,
      lastAt: now,
      velocity: 0,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function moveMobileSheetDrag(
    event: ReactPointerEvent<HTMLElement>,
    sheet: string,
  ) {
    const drag = mobileSheetDragState.current;
    if (!drag || drag.sheet !== sheet) return;
    if (Math.abs(event.clientY - drag.startY) > 8)
      mobileSheetSuppressClick.current = true;
    const now = performance.now();
    drag.velocity =
      (event.clientY - drag.lastY) / Math.max(1, now - drag.lastAt);
    drag.lastY = event.clientY;
    drag.lastAt = now;
    setMobileSheetDrag({
      sheet,
      offset: Math.max(0, event.clientY - drag.startY),
      dragging: true,
    });
  }
  function captureMobileSheetClick(event: MouseEvent<HTMLElement>) {
    if (!mobileSheetSuppressClick.current) return;
    mobileSheetSuppressClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  }
  function finishMobileSheetDrag(sheet: string, close: () => void) {
    const drag = mobileSheetDragState.current;
    if (!drag || drag.sheet !== sheet) return;
    mobileSheetDragState.current = null;
    const shouldClose = drag.lastY - drag.startY > 85 || drag.velocity > 0.55;
    window.setTimeout(() => { mobileSheetSuppressClick.current = false; }, 0);
    setMobileSheetDrag({
      sheet,
      offset: shouldClose ? window.innerHeight : 0,
      dragging: false,
    });
    window.setTimeout(
      () => {
        if (shouldClose) close();
        setMobileSheetDrag((current) =>
          current?.sheet === sheet ? null : current,
        );
      },
      shouldClose ? 270 : 260,
    );
  }
  function cancelMobileSheetDrag(sheet: string) {
    mobileSheetDragState.current = null;
    setMobileSheetDrag((current) =>
      current?.sheet === sheet
        ? { sheet, offset: 0, dragging: false }
        : current,
    );
    window.setTimeout(
      () =>
        setMobileSheetDrag((current) =>
          current?.sheet === sheet ? null : current,
        ),
      260,
    );
  }
  /**
   * A dedicated grip reorders on contact — no long press. Row geometry is snapshotted
   * once at drag start, so the live CSS shifts applied to the other rows can never feed
   * back into the hit test and make the target oscillate.
   */
  function beginMobileQueueReorder(
    event: ReactPointerEvent<HTMLButtonElement>,
    index: number,
  ) {
    const list = mobileQueueListRef.current;
    if (!list) return;
    event.stopPropagation();
    event.preventDefault();
    const slots = Array.from(
      list.querySelectorAll<HTMLElement>("[data-queue-index]"),
    ).map((row) => ({
      index: Number(row.dataset.queueIndex),
      top: row.offsetTop,
      height: row.offsetHeight,
    }));
    if (!slots.length) return;
    const rowHeight =
      slots.find((slot) => slot.index === index)?.height ?? slots[0].height;
    mobileQueueReorderRef.current = {
      from: index,
      to: index,
      offset: 0,
      active: true,
      pointerId: event.pointerId,
      startY: event.clientY,
      startScrollTop: list.scrollTop,
      rowHeight,
      slots,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setMobileQueueReorder({
      from: index,
      to: index,
      offset: 0,
      active: true,
      rowHeight,
    });
    navigator.vibrate?.(8);
  }
  function moveMobileQueueReorder(event: ReactPointerEvent<HTMLButtonElement>) {
    const reorder = mobileQueueReorderRef.current;
    const list = mobileQueueListRef.current;
    if (!reorder || !list || reorder.pointerId !== event.pointerId) return;
    const bounds = list.getBoundingClientRect();
    if (event.clientY < bounds.top + 40) list.scrollTop -= 10;
    else if (event.clientY > bounds.bottom - 40) list.scrollTop += 10;
    // Content coordinates keep the target stable while the list auto-scrolls.
    const pointerContentY = event.clientY - bounds.top + list.scrollTop;
    const landing =
      reorder.slots.find(
        (slot) => pointerContentY < slot.top + slot.height,
      ) ?? reorder.slots[reorder.slots.length - 1];
    reorder.to = Math.max(
      0,
      Math.min(reorder.slots.length - 1, landing.index),
    );
    reorder.offset =
      event.clientY - reorder.startY + (list.scrollTop - reorder.startScrollTop);
    setMobileQueueReorder({
      from: reorder.from,
      to: reorder.to,
      offset: reorder.offset,
      active: true,
      rowHeight: reorder.rowHeight,
    });
  }
  function finishMobileQueueReorder(
    event: ReactPointerEvent<HTMLButtonElement>,
  ) {
    const reorder = mobileQueueReorderRef.current;
    mobileQueueReorderRef.current = null;
    setMobileQueueReorder(null);
    if (reorder && reorder.pointerId === event.pointerId && reorder.from !== reorder.to)
      void run(() => api.queueMove(reorder.from, reorder.to));
  }
  function cancelMobileQueueReorder() {
    mobileQueueReorderRef.current = null;
    setMobileQueueReorder(null);
  }
  const queueSwipeRemoveThreshold = 0.32;
  function beginMobileQueueSwipe(
    event: ReactPointerEvent<HTMLElement>,
    index: number,
  ) {
    if (mobileQueueReorderRef.current) return;
    // The sheet captures the pointer on its own root, which would retarget every
    // later move away from this row. Keep the gesture local, as the drag handle does.
    event.stopPropagation();
    mobileQueueSwipeRef.current = {
      index,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      width: event.currentTarget.getBoundingClientRect().width || 1,
      axis: "undecided",
    };
  }
  function moveMobileQueueSwipe(event: ReactPointerEvent<HTMLElement>) {
    const swipe = mobileQueueSwipeRef.current;
    if (!swipe || swipe.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - swipe.startX;
    const deltaY = event.clientY - swipe.startY;
    if (swipe.axis === "undecided") {
      if (Math.abs(deltaY) > 10 && Math.abs(deltaY) >= Math.abs(deltaX)) {
        swipe.axis = "vertical";
        return;
      }
      if (Math.abs(deltaX) <= 12 || Math.abs(deltaX) < Math.abs(deltaY) * 1.3)
        return;
      swipe.axis = "horizontal";
      // The sheet must not follow a sideways gesture, nor swallow the release.
      cancelMobileSheetDrag("queue");
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    if (swipe.axis !== "horizontal") return;
    setMobileQueueSwipe({
      index: swipe.index,
      offset: deltaX,
      width: swipe.width,
      releasing: false,
    });
  }
  function finishMobileQueueSwipe(event: ReactPointerEvent<HTMLElement>) {
    const swipe = mobileQueueSwipeRef.current;
    mobileQueueSwipeRef.current = null;
    if (!swipe || swipe.pointerId !== event.pointerId) return;
    if (swipe.axis !== "horizontal") return;
    // A committed swipe must not also register as a tap on the song.
    mobileSheetSuppressClick.current = true;
    window.setTimeout(() => {
      mobileSheetSuppressClick.current = false;
    }, 0);
    const travelled = event.clientX - swipe.startX;
    if (Math.abs(travelled) < swipe.width * queueSwipeRemoveThreshold) {
      setMobileQueueSwipe({
        index: swipe.index,
        offset: 0,
        width: swipe.width,
        releasing: true,
      });
      window.setTimeout(
        () =>
          setMobileQueueSwipe((current) =>
            current?.index === swipe.index ? null : current,
          ),
        220,
      );
      return;
    }
    setMobileQueueSwipe({
      index: swipe.index,
      offset: Math.sign(travelled) * swipe.width,
      width: swipe.width,
      releasing: true,
    });
    navigator.vibrate?.(10);
    window.setTimeout(() => {
      void run(() => api.queueRemove(swipe.index));
      setMobileQueueSwipe((current) =>
        current?.index === swipe.index ? null : current,
      );
    }, 170);
  }
  function cancelMobileQueueSwipe() {
    const swipe = mobileQueueSwipeRef.current;
    mobileQueueSwipeRef.current = null;
    if (!swipe) return;
    setMobileQueueSwipe((current) =>
      current?.index === swipe.index ? null : current,
    );
  }
  function beginMetadataSheetDrag(event: ReactPointerEvent<HTMLElement>) {
    const target = event.target;
    if (target instanceof Element && target.closest("button, input, select, textarea, .metadata-sheet-handle")) return;
    const now = performance.now();
    metadataSheetDrag.current = {
      startY: event.clientY,
      lastY: event.clientY,
      lastAt: now,
      velocity: 0,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setMetadataSheetDragging(true);
  }
  function moveMetadataSheetDrag(event: ReactPointerEvent<HTMLElement>) {
    const drag = metadataSheetDrag.current;
    if (!drag) return;
    const now = performance.now();
    drag.velocity =
      (event.clientY - drag.lastY) / Math.max(1, now - drag.lastAt);
    drag.lastY = event.clientY;
    drag.lastAt = now;
    setMetadataSheetDragY(Math.max(0, event.clientY - drag.startY));
  }
  function endMetadataSheetDrag() {
    const drag = metadataSheetDrag.current;
    metadataSheetDrag.current = null;
    setMetadataSheetDragging(false);
    if (drag && (drag.lastY - drag.startY > 105 || drag.velocity > 0.58)) {
      setMetadataSheetDragY(0);
      setMetadataTrack(null);
    } else {
      setMetadataSheetDragY(0);
    }
  }

  async function chooseFolder() {
    if (!isTauri()) {
      setMessage("Open the desktop app to choose music folders.");
      return;
    }
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: "Choose a music folder",
      });
      if (typeof selected !== "string") return;
      setScanning(true);
      setMessage("");
      const scanned = await api.scanFolder(selected);
      setTracks(scanned);
      setPlayer(await api.state());
      const canonical =
        scanned.find((track) => track.rootPath === selected)?.rootPath ??
        selected;
      setRoots((prior) =>
        prior.includes(canonical) ? prior : [...prior, canonical],
      );
    } catch (error) {
      setMessage(String(error));
    } finally {
      setScanning(false);
    }
  }
  async function importAudioPayloads(
    payloads: { name: string; dataBase64: string }[],
    playImported = false,
  ) {
    if (!isTauri()) {
      setMessage("Open MichoPlay to import local audio.");
      return;
    }
    const supported = payloads.filter((file) =>
      /\.(mp3|flac|wav|ogg|opus|m4a|aac|aiff|aif)$/i.test(file.name),
    );
    if (!supported.length) {
      setMessage("Choose one or more supported audio files.");
      return;
    }
    if (supported.length > 100) {
      setMessage("Choose no more than 100 audio files at a time.");
      return;
    }
    setScanning(true);
    setMessage("");
    try {
      if (playImported) {
        const scanned = await api.importAndPlayFiles(supported);
        setTracks(scanned);
        setPlayer(await api.state());
        setRoots((prior) => [
          ...new Set([...prior, ...scanned.map((track) => track.rootPath)]),
        ]);
        showToast(
          `Opened ${supported.length} ${supported.length === 1 ? "song" : "songs"}.`,
        );
        return;
      }
      let imported = 0;
      const failures: string[] = [];
      for (const [index, file] of supported.entries()) {
        setMessage(`Importing ${index + 1} of ${supported.length}…`);
        try {
          await api.importFiles([file]);
          imported++;
        } catch (error) {
          failures.push(`${file.name}: ${String(error)}`);
        }
      }
      if (!imported)
        throw new Error(
          failures[0] ?? "No selected audio files could be imported.",
        );
      const musicDirectory = await api.importDirectory();
      const scanned = await api.scanFolder(musicDirectory);
      setTracks(scanned);
      setPlayer(await api.state());
      setRoots((prior) =>
        prior.includes(musicDirectory) ? prior : [...prior, musicDirectory],
      );
      const importMessage = `Imported ${imported} ${imported === 1 ? "song" : "songs"}.${failures.length ? ` ${failures.length} file${failures.length === 1 ? "" : "s"} skipped.` : ""}`;
      if (failures.length) setMessage(importMessage);
      else showToast(importMessage);
    } catch (error) {
      setMessage(`Music import failed: ${String(error)}`);
    } finally {
      setScanning(false);
    }
  }
  async function importAudioFiles(files: File[]) {
    const supported = files.filter(
      (file) =>
        file.type.startsWith("audio/") ||
        /\.(mp3|flac|wav|ogg|opus|m4a|aac|aiff|aif)$/i.test(file.name),
    );
    if (!supported.length) {
      setMessage("Choose one or more supported audio files.");
      return;
    }
    if (supported.some((file) => file.size > 256 * 1024 * 1024)) {
      setMessage("Each audio file must be 256 MB or smaller.");
      return;
    }
    const payloads = await Promise.all(
      supported.map(async (file) => ({
        name: file.name,
        dataBase64: await fileToBase64(file),
      })),
    );
    await importAudioPayloads(payloads);
  }
  function showMobileDownloadFeedback(
    source?: DOMRect,
    label = "Added to Downloads",
  ) {
    const target = downloadNavRef.current?.getBoundingClientRect();
    const x = Math.max(
      16,
      Math.min(
        window.innerWidth - 16,
        source ? source.left + source.width / 2 : window.innerWidth / 2,
      ),
    );
    const y = Math.max(
      24,
      Math.min(
        window.innerHeight - 80,
        source ? source.top + source.height / 2 : window.innerHeight / 2,
      ),
    );
    const targetX = target
      ? target.left + target.width / 2
      : window.innerWidth * 0.9;
    const targetY = target
      ? target.top + target.height / 2
      : window.innerHeight - 44;
    setDownloadFeedback({
      key: ++downloadFeedbackVersion.current,
      label,
      x,
      y,
      targetX,
      targetY,
    });
  }
  function openMobileDownloads() {
    setMobileTab("downloads");
    setUnseenDownloadIds([]);
    setDownloadFeedback(null);
  }
  async function queueYoutubeDownload(
    selected: YoutubeSearchResult,
    source?: DOMRect,
    playlist?: YoutubeDownloadPlaylist,
    trustArtist = false,
  ) {
    setMessage("");
    try {
      // The Android picker result can carry a Music/short-link URL variant.
      // Queue video IDs as the canonical watch URL so native validation and
      // yt-dlp receive the same stable URL on every mobile search result.
      const downloadUrl =
        isAndroid && !selected.isPlaylist && /^[\w-]{11}$/.test(selected.id)
          ? `https://www.youtube.com/watch?v=${selected.id}`
          : selected.url;
      const metadata = selected.isPlaylist
        ? { title: selected.title, artist: "" }
        : cleanDownloadMetadata(selected.title, selected.artist, trustArtist);
      const item = await api.youtubeDownloadEnqueue(
        downloadUrl,
        metadata.title,
        selected.thumbnail,
        selected.isPlaylist,
        playlist,
        metadata.artist,
      );
      setYoutubeDownloads((prior) =>
        prior.some((download) => download.id === item.id)
          ? prior
          : [item, ...prior],
      );
      if (isAndroid) {
        setUnseenDownloadIds((prior) =>
          prior.includes(item.id) ? prior : [...prior, item.id],
        );
        if (!playlist) showMobileDownloadFeedback(source);
      } else {
        setPanelView("downloads");
        setShowPanel(true);
      }
      return true;
    } catch (error) {
      const rawError = error instanceof Error ? error.message : String(error);
      setMessage(youtubeDownloadErrorText(rawError, selected.isPlaylist));
      return false;
    }
  }
  function requestYoutubeDownload(
    selected: YoutubeSearchResult,
    query?: string,
    source?: DOMRect,
  ) {
    if (query) rememberSearch(query);
    if (selected.isPlaylist) {
      setPlaylistSelection(selected);
      return;
    }
    const existing = youtubeDownloads.find(
      (download) =>
        download.url === selected.url &&
        !["failed", "cancelled"].includes(download.status),
    );
    if (existing) {
      if (isAndroid) {
        setUnseenDownloadIds((prior) =>
          prior.includes(existing.id) ? prior : [...prior, existing.id],
        );
        showMobileDownloadFeedback(source, "Already in Downloads");
      }
      return;
    }
    if (globalYoutubeDownloadRequested.includes(selected.url)) return;
    setGlobalYoutubeDownloadRequested((prior) =>
      prior.includes(selected.url) ? prior : [...prior, selected.url],
    );
    void queueYoutubeDownload(selected, source).then((queued) => {
      if (!queued)
        setGlobalYoutubeDownloadRequested((prior) =>
          prior.filter((url) => url !== selected.url),
        );
    });
  }

  function sharedTrackIsOnDevice(song: SharedSongItem): Track | undefined {
    const title = normalizeText(song.title);
    const artist = normalizeText(song.artist);
    const artistIsUnknown = !artist || ["unknown", "unknown artist", "n a", "null", "undefined"].includes(artist);
    return tracks.find((track) => normalizeText(track.title) === title && (artistIsUnknown || normalizeText(track.artist) === artist));
  }

  async function findSharedDownload(song: SharedSongItem): Promise<YoutubeSearchResult | null> {
    const normalizedArtist = normalizeText(song.artist);
    const artistIsUnknown = !normalizedArtist || ["unknown", "unknown artist", "n a", "null", "undefined"].includes(normalizedArtist);
    const querySong = { title: song.title, artist: artistIsUnknown ? "" : song.artist, durationSeconds: null };
    const results = await api.youtubeSearch(songQuery(querySong), 10, 0, false, false);
    const match = matchYoutubeSong(querySong, results);
    return match ? { ...match, title: song.title, artist: song.artist } : null;
  }

  async function downloadSharedSong(song: SharedSongItem) {
    if (sharedDownloadBusy || sharedTrackIsOnDevice(song)) return;
    setSharedDownloadBusy(true);
    setPendingCloudDownload(songIdentity(song));
    try {
      const result = await findSharedDownload(song);
      if (!result) {
        showToast(`Couldn’t find a confident download match for “${song.title}”.`);
        return;
      }
      const queued = await queueYoutubeDownload(result, undefined, undefined, true);
      if (queued) showToast(`Added “${song.title}” to Downloads.`);
    } catch {
      showToast("Couldn’t find a download source. Check your connection and try again.");
    } finally {
      setSharedDownloadBusy(false);
      setPendingCloudDownload(null);
    }
  }

  async function downloadSharedPlaylist(title: string, songs: SharedSongItem[]) {
    if (sharedDownloadBusy) return;
    const missing = songs.filter((song) => !sharedTrackIsOnDevice(song));
    if (!missing.length) {
      showToast("All songs in this playlist are already on your device.");
      return;
    }

    setSharedDownloadBusy(true);
    setMessage("");
    const resolved: { result: YoutubeSearchResult }[] = [];
    const unresolved: string[] = [];
    const seenUrls = new Set(youtubeDownloads.filter((item) => !["failed", "cancelled"].includes(item.status)).map((item) => item.url));
    try {
      for (const [index, song] of missing.entries()) {
        setMessage(`Finding ${index + 1} of ${missing.length} playlist downloads…`);
        try {
          const result = await findSharedDownload(song);
          if (!result) {
            unresolved.push(song.title);
            continue;
          }
          if (seenUrls.has(result.url)) continue;
          seenUrls.add(result.url);
          resolved.push({ result });
        } catch {
          unresolved.push(song.title);
        }
      }

      if (!resolved.length) {
        showToast(unresolved.length ? "No confident download matches were found." : "These songs are already in Downloads.");
        return;
      }

      const batch = createDownloadBatch(title, resolved.length);
      let queued = 0;
      for (const [index, item] of resolved.entries()) {
        const result = await queueYoutubeDownload(item.result, undefined, batch(index), true);
        if (result) queued += 1;
      }
      showToast(unresolved.length
        ? `Queued ${queued} songs. ${unresolved.length} couldn’t be matched confidently.`
        : `Queued ${queued} songs from ${title}.`);
    } finally {
      setSharedDownloadBusy(false);
      if (messageTimeout.current === null) setMessage("");
    }
  }

  async function downloadPlaylist(playlist: Playlist) {
    if (playlistDownloadBusy || sharedDownloadBusy) return;
    setPlaylistActionsOpen(false);
    const cloudPlaylist = cloudPlaylists.find((item) => item.id === playlist.id);
    const songs = (cloudPlaylist?.songs ?? []).filter((song) => isKnownArtist(song.artist));
    if (!songs.length) {
      showToast("This playlist has no cloud songs to download.");
      return;
    }

    setPlaylistDownloadBusy(playlist.id);
    try {
      await downloadSharedPlaylist(playlist.name, songs);
    } finally {
      setPlaylistDownloadBusy(null);
    }
  }

  async function queueSelectedPlaylistSongs(songs: YoutubeSearchResult[]) {
    const playlist = playlistSelection;
    setPlaylistSelection(null);
    if (!playlist || songs.length === 0) return;
    const queueable = songs.filter(
      (song) =>
        !youtubeDownloads.some(
          (item) =>
            item.url === song.url &&
            !["failed", "cancelled"].includes(item.status),
        ),
    );
    const batch = createDownloadBatch(playlist.title, queueable.length);
    let queued = 0;
    for (const [index, song] of queueable.entries()) {
      const context = batch(index);
      if (await queueYoutubeDownload(song, undefined, context)) queued += 1;
    }
    if (isAndroid) {
      setMobileTab("downloads");
      if (queued > 0)
        showMobileDownloadFeedback(
          undefined,
          `Added ${queued} ${queued === 1 ? "song" : "songs"}`,
        );
    } else {
      setPanelView("downloads");
      setShowPanel(true);
      if (queued > 0)
        showToast(
          `Added ${queued} ${queued === 1 ? "song" : "songs"} from “${playlist.title}”.`,
        );
    }
  }

  async function playYoutubeDownload(item: YoutubeDownload) {
    let matching = tracksForDownload(item, tracks, youtubeDirectory);
    if (!matching.length)
      matching = tracksForDownload(
        item,
        await syncYoutubeLibrary(),
        youtubeDirectory,
      );
    if (matching.length) {
      const trackIds = matching.map((track) => track.id);
      if (matching[0].id === player.currentTrackId && playbackSource === sourceId("download", item.id)) {
        await run(api.toggle);
        return;
      }
      await run(() => startSource(trackIds, trackIds[0], sourceId("download", item.id)));
    } else
      setMessage(
        "The downloaded audio could not be found in Music/MichoPlay. Try refreshing the library.",
      );
  }
  function openDownloadedTrackMenu(item: YoutubeDownload, event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const track = tracksForDownload(item, tracks, youtubeDirectory)[0];
    if (track) {
      openTrackMenuAt(track, rect);
      return;
    }
    if (!youtubeDirectory) {
      setMessage(
        "This download is still being added to your library. Try again shortly.",
      );
      return;
    }
    void syncYoutubeLibrary()
      .then((scanned) => {
        const target = tracksForDownload(item, scanned, youtubeDirectory)[0];
        if (target) openTrackMenuAt(target, rect);
        else
          setMessage(
            "The downloaded song could not be found in Music/MichoPlay.",
          );
      })
      .catch((error) => setMessage(String(error)));
  }
  async function controlYoutubeDownload(
    id: string,
    action: "pause" | "resume" | "cancel" | "remove",
  ) {
    const item = youtubeDownloads.find((download) => download.id === id);
    if (isAndroid && action === "resume" && item) {
      const optimistic: YoutubeDownload[] = newestDownloadsFirst(
        latestYoutubeDownloads.current.map((download) =>
          download.id === id
            ? {
                ...download,
                status: "queued",
                phase: "queued",
                message: "Waiting to resume…",
              }
            : download,
        ),
      );
      latestYoutubeDownloads.current = optimistic;
      youtubeDownloadsVersion.current += 1;
      setYoutubeDownloads(optimistic);
    }
    try {
      if (action === "pause") await api.youtubeDownloadPause(id);
      else if (action === "resume") await api.youtubeDownloadResume(id);
      else if (action === "cancel") await api.youtubeDownloadCancel(id);
      else await api.youtubeDownloadRemove(id);
      if (item && (action === "cancel" || action === "remove"))
        setGlobalYoutubeDownloadRequested((prior) =>
          prior.filter((url) => url !== item.url),
        );
    } catch (error) {
      setMessage(youtubeDownloadErrorText(String(error)));
    }
  }
  async function clearYoutubeDownloads() {
    try {
      const finished = youtubeDownloads.filter(isFinishedYoutubeDownload);
      if (!finished.length) return;
      for (const item of finished) await api.youtubeDownloadRemove(item.id);
      const remaining = await api.youtubeDownloadsState();
      const remainingUrls = new Set(remaining.map((item) => item.url));
      setYoutubeDownloads(remaining);
      setGlobalYoutubeDownloadRequested((prior) =>
        prior.filter((url) => remainingUrls.has(url)),
      );
    } catch (error) {
      setMessage(String(error));
    }
  }
  function chooseLibrarySource() {
    if (isAndroid) {
      setScanning(true);
      setMessage("");
      void api
        .pickMusicFolder()
        .then(async ({ path, count, name }) => {
          const nextRoots = [...new Set([...roots, path])];
          const scanned = await api.refresh(nextRoots);
          setTracks(scanned);
          setPlayer(await api.state());
          setRoots(nextRoots);
          showToast(
            `Added ${count} ${count === 1 ? "song" : "songs"} from ${name}.`,
          );
        })
        .catch((error) => {
          if (!String(error).toLowerCase().includes("cancel"))
            setMessage(String(error));
        })
        .finally(() => setScanning(false));
    } else void chooseFolder();
  }
  async function chooseAndroidAudioFiles() {
    setScanning(true);
    setMessage("");
    try {
      const paths = await api.pickAudioFiles();
      if (!paths.length) return;
      const scanned = await api.addAudioFiles(paths);
      setTracks(scanned);
      setPlayer(await api.state());
      setRoots((prior) => [
        ...new Set([
          ...prior,
          ...paths.map((path) => path.replace(/[\\/][^\\/]+$/, "")),
        ]),
      ]);
      showToast(
        `Added ${paths.length} selected ${paths.length === 1 ? "song" : "songs"} and scanned their folders.`,
      );
    } catch (error) {
      if (!String(error).toLowerCase().includes("cancel"))
        setMessage(String(error));
    } finally {
      setScanning(false);
    }
  }
  function openYoutubePage() {
    const youtube = youtubePlaylist ?? {
      id: "michoplay-youtube",
      name: "YouTube",
      trackIds: [],
    };
    if (!youtubePlaylist)
      setPlaylists((prior) =>
        prior.some((item) => item.name.trim().toLocaleLowerCase() === "youtube")
          ? prior
          : [youtube, ...prior],
      );
    navigate({
      section: "Playlists",
      detail: { kind: "playlist", key: youtube.id, title: youtube.name },
    }, isAndroid ? "youtube" : "home");
  }
  function openDiscoverPage() {
    openDiscoverBrowse();
  }
  function openDiscoverBrowse(seedArtist = "") {
    setDiscoverySearchRequest(0);
    setDiscoveryInitialTrack(null);
    setDiscoveryInitialLocalTrack(null);
    setDiscoveryInitialQuery("");
    setDiscoverySeedOverride(seedArtist.trim());
    setSearchOpen(false);
    setDiscoveryBrowseRequest((current) => current + 1);
    navigate({ section: "Discover" });
  }
  function openDiscoverSearch(query?: string) {
    if (!query?.trim()) {
      openDiscoverBrowse();
      return;
    }
    setDiscoveryInitialTrack(null);
    setDiscoveryInitialLocalTrack(null);
    setDiscoverySeedOverride("");
    setDiscoveryBrowseRequest(0);
    setSearchOpen(false);
    setDiscoveryInitialQuery(query.trim());
    setDiscoverySearchRequest((current) => current + 1);
    navigate({ section: "Discover" });
  }
  function openDiscoveryTrack(track: DiscoveryTrack) {
    setDiscoveryInitialTrack(track);
    setDiscoveryInitialLocalTrack(null);
    setDiscoverySeedOverride("");
    setDiscoveryInitialQuery("");
    setDiscoveryBrowseRequest(0);
    setDiscoverySearchRequest((current) => current + 1);
    navigate({ section: "Discover" });
  }
  function openLocalTrackRadio(track: Track) {
    setMenu(null);
    setDiscoveryInitialTrack(null);
    setDiscoveryInitialLocalTrack(track);
    setDiscoveryInitialQuery("");
    setDiscoverySeedOverride("");
    setDiscoveryBrowseRequest(0);
    setSearchOpen(false);
    setDiscoverySearchRequest((current) => current + 1);
    navigate({ section: "Discover" });
  }
  function openLocalArtistsLike(track: Track) {
    setMenu(null);
    openDiscoverBrowse(track.artist);
  }
  function openSpotifyPage() {
    navigate({ section: "Spotify" });
  }

  async function removeFolder(folder: string) {
    try {
      const remaining = await api.removeFolder(folder);
      setTracks(remaining);
      setRoots((prior) => prior.filter((root) => root !== folder));
      setMessage("");
      void api
        .state()
        .then(setPlayer)
        .catch((error) => setMessage(String(error)));
      return true;
    } catch (error) {
      setConfirmationError(String(error));
      return false;
    }
  }
  async function completeConfirmation() {
    if (!confirmation || confirmationBusy) return;
    const accepted = confirmation;
    setConfirmationError(null);
    setConfirmationBusy(true);
    try {
      if ((await accepted.confirm()) !== false) {
        setConfirmation((current) => (current === accepted ? null : current));
      }
    } finally {
      setConfirmationBusy(false);
    }
  }
  function confirmRemoveFolder(folder: string) {
    setConfirmationError(null);
    setConfirmation({
      title: "Remove music folder?",
      message: `“${folder}” will be removed from your library. The files on disk will stay untouched.`,
      label: "Remove folder",
      confirm: () => removeFolder(folder),
    });
  }
  async function deleteAudioTrack(track: Track) {
    try {
      const remaining = await api.deleteTrack(track.id);
      setTracks(remaining);
      setPlayer(await api.state());
      showToast(`Deleted “${track.title}” from your device.`);
      return true;
    } catch (error) {
      if (isAndroid) setMessage(String(error));
      else setConfirmationError(String(error));
      return false;
    }
  }
  function confirmDeleteAudioTrack(track: Track) {
    setMenu(null);
    setConfirmationError(null);
    setConfirmation({
      title: "Delete from device?",
      message: `“${track.title}” will be permanently deleted from your device.`,
      label: "Delete from device",
      confirm: () => deleteAudioTrack(track),
    });
  }
  function confirmDeletePlaylist(playlist: Playlist) {
    setConfirmationError(null);
    setConfirmation({
      title: "Delete playlist?",
      message: `“${playlist.name}” and its song list will be removed. Your music files will stay untouched.`,
      label: "Delete playlist",
      confirm: () => {
        void queueLibraryChange({ kind: "playlist-delete", playlistId: playlist.id });
        setPlaylists((prior) => prior.filter((item) => item.id !== playlist.id));
        navigate({ section: "Playlists" });
        setConfirmation(null);
        setPlaylistActionsOpen(false);
      },
    });
  }
  function confirmRemovePlaylistTrack(playlist: Playlist, track: Track) {
    setConfirmationError(null);
    setConfirmation({
      title: "Remove song from playlist?",
      message: `“${track.title}” will be removed from “${playlist.name}”.`,
      label: "Remove song",
      confirm: () => {
        void removeCloudPlaylistTrack(playlist, track);
        setPlaylists((prior) =>
          prior.map((item) =>
            item.id === playlist.id
              ? {
                  ...item,
                  trackIds: item.trackIds.filter((id) => id !== track.id),
                }
              : item,
          ),
        );
        setConfirmation(null);
        setMenu(null);
      },
    });
  }
  function confirmRemoveCloudPlaylistSong(playlist: Playlist, song: CloudSongRow) {
    setConfirmationError(null);
    setConfirmation({
      title: "Remove song from playlist?",
      message: `“${song.title}” will be removed from “${playlist.name}”.`,
      label: "Remove song",
      confirm: async () => {
        if (!backendUser || !backendSettings?.cloud_sync_enabled || !backendSettings.playlist_sync_enabled) {
          showToast("Sign in and turn on playlist sync to remove this cloud song.");
          return false;
        }
        const cloudPlaylist = cloudPlaylists.find((item) => item.id === playlist.id);
        if (!cloudPlaylist) {
          showToast("This cloud playlist is unavailable. Sync your library and try again.");
          return false;
        }
        await queueLibraryChange({ kind: "song-delete", playlistId: playlist.id, entryId: song.id, song: { title: song.title, artist: song.artist } });
        if (accountSessionRef.current !== backendUser.id) return false;
        const updated = cloudPlaylists.map((item) => item.id === playlist.id ? { ...item, songs: item.songs.filter((entry) => entry.id !== song.id) } : item);
        setCloudPlaylists(updated); saveStoredData("cloud-playlists", JSON.stringify(updated));
        return true;
      },
    });
  }
  function storeDiscoveryMetadata(trackId: number, discovery: DiscoveryTrack) {
    const metadata = { url: discovery.url, artwork: discovery.artwork, spotify_url: discovery.spotify_url };
    const savedMetadata = stored<Record<string, typeof metadata>>("discovery-track-metadata", {});
    savedMetadata[String(trackId)] = metadata;
    saveStoredData("discovery-track-metadata", JSON.stringify(savedMetadata));
    return metadata;
  }
  function toggleFavorite(id: number, discovery?: { url?: string; artwork?: string; spotify_url?: string }) {
    const adding = !favorites.includes(id);
    setFavorites((prior) => prior.includes(id) ? prior.filter((item) => item !== id) : [...prior, id]);
    const track = tracks.find((item) => item.id === id);
    if (!track || !backendUser || !backendSettings?.cloud_sync_enabled || !backendSettings.playlist_sync_enabled) return;
    if (!isKnownArtist(track.artist)) return;
    void queueLibraryChange({ kind: "favorite", saved: adding, song: { title: track.title, artist: track.artist, ...(discovery ? { source_url: discovery.url, image_url: discovery.artwork, spotify_url: discovery.spotify_url } : {}) } });
  }

  function hideTrack(track: Track) {
    setHiddenTrackIds((prior) =>
      prior.includes(track.id) ? prior : [...prior, track.id],
    );
    setMenu(null);
    void api
      .state()
      .then(async (state) => {
        const queuedIndexes = state.queue
          .flatMap((id, index) => (id === track.id ? [index] : []))
          .reverse();
        for (const index of queuedIndexes) await api.queueRemove(index);
        if (state.currentTrackId === track.id && state.isPlaying)
          await api.setPlaying(false);
        setPlayer(await api.state());
      })
      .catch((error) =>
        setMessage(
          `Could not remove the hidden song from the queue: ${String(error)}`,
        ),
      );
  }
  function restoreTrack(id: number) {
    setHiddenTrackIds((prior) => prior.filter((trackId) => trackId !== id));
  }
  function startResize(which: "sidebar" | "panel", event: ReactPointerEvent) {
    event.preventDefault();
    const start = event.clientX;
    const width = which === "sidebar" ? sidebarWidth : panelWidth;
    const move = (next: globalThis.PointerEvent) => {
      if (which === "sidebar")
        setSidebarWidth(
          Math.max(184, Math.min(360, width + next.clientX - start)),
        );
      else
        setPanelWidth(
          Math.max(250, Math.min(460, width - next.clientX + start)),
        );
    };
    const done = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", done);
      window.removeEventListener("pointercancel", done);
      document.body.classList.remove("resizing");
    };
    document.body.classList.add("resizing");
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", done);
    window.addEventListener("pointercancel", done);
  }

  const trackMap = useMemo(
    () => new Map(tracks.map((track) => [track.id, track])),
    [tracks],
  );
  const hiddenTrackSet = useMemo(
    () => new Set(hiddenTrackIds),
    [hiddenTrackIds],
  );
  const availableTracks = useMemo(
    () => tracks.filter((track) => !hiddenTrackSet.has(track.id)),
    [tracks, hiddenTrackSet],
  );
  const hiddenTracks = useMemo(
    () => tracks.filter((track) => hiddenTrackSet.has(track.id)),
    [tracks, hiddenTrackSet],
  );
  const normalizedTrackSearch = useMemo(
    () =>
      new Map(
        tracks.map((track) => [
          track.id,
          `${track.title} ${track.artist} ${track.album} ${track.folderName}`.toLocaleLowerCase(),
        ]),
      ),
    [tracks],
  );
  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
  const addSongsFilteredTracks = useMemo(() => {
    if (!addSongsPlaylistId) return [];
    return availableTracks.filter(
      (track) =>
        !addSongsSearchTerm ||
        normalizedTrackSearch.get(track.id)?.includes(addSongsSearchTerm),
    );
  }, [
    addSongsPlaylistId,
    availableTracks,
    addSongsSearchTerm,
    normalizedTrackSearch,
  ]);
  const addSongsVisibleTracks = addSongsFilteredTracks.slice(
    0,
    addSongsVisibleLimit,
  );
  const addSongsSelectedSet = useMemo(
    () => new Set(addSongsSelected),
    [addSongsSelected],
  );
  const addSongsAlreadyAddedSet = useMemo(
    () =>
      new Set(
        playlists.find((item) => item.id === addSongsPlaylistId)?.trackIds ??
          [],
      ),
    [playlists, addSongsPlaylistId],
  );
  const visibleQueue = queueExpanded ? player.queue : player.queue.slice(0, 80);
  const fullBrowsePlaylist =
    playlists.find((playlist) => playlist.id === fullBrowsePlaylistId) ?? null;
  const fullBrowsePlaylistTracks = useMemo(
    () =>
      fullBrowsePlaylist?.trackIds.flatMap((id) =>
        !hiddenTrackSet.has(id) && trackMap.get(id) ? [trackMap.get(id)!] : [],
      ) ?? [],
    [fullBrowsePlaylist, trackMap, hiddenTrackSet],
  );
  const current =
    player.currentTrackId === null
      ? null
      : (trackMap.get(player.currentTrackId) ?? null);
  const currentArtworkDataUrl = useArtwork(current?.artworkKey);
  const recentTracks = useMemo(
    () =>
      listeningHistory
        .slice()
        .sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)
        .flatMap((entry) =>
          !hiddenTrackSet.has(entry.trackId) && trackMap.has(entry.trackId)
            ? [trackMap.get(entry.trackId)!]
            : [],
        ),
    [listeningHistory, trackMap, hiddenTrackSet],
  );
  const listeningArtistSeeds = useMemo(() => {
    const knownArtist = (value: string) => value.trim() && !/^(unknown(?: artist)?|n\/a|none|null|-)$/i.test(value.trim());
    const scores = new Map<string, { name: string; playCount: number; lastPlayedAt: number }>();
    for (const entry of listeningHistory) {
      const name = trackMap.get(entry.trackId)?.artist.trim() ?? "";
      if (!knownArtist(name)) continue;
      const key = name.toLocaleLowerCase();
      const score = scores.get(key) ?? { name, playCount: 0, lastPlayedAt: 0 };
      score.playCount += Math.max(0, entry.playCount || 0);
      score.lastPlayedAt = Math.max(score.lastPlayedAt, entry.lastPlayedAt || 0);
      scores.set(key, score);
    }
    if (!scores.size) {
      for (const track of tracks) {
        const name = track.artist.trim();
        if (knownArtist(name) && !scores.has(name.toLocaleLowerCase())) scores.set(name.toLocaleLowerCase(), { name, playCount: 0, lastPlayedAt: 0 });
      }
    }
    return [...scores.values()].sort((a, b) => b.playCount - a.playCount || b.lastPlayedAt - a.lastPlayedAt).slice(0, 8);
  }, [listeningHistory, trackMap, tracks]);
  const listeningArtists = useMemo(() => listeningArtistSeeds.slice(0, 4).map(({ name }) => name), [listeningArtistSeeds]);
  const recommendationArtistSeeds = useMemo(() => listeningArtistSeeds.slice(0, 5), [listeningArtistSeeds]);
  const nowPlayingTrack = current;
  const nowPlayingIsActive = current !== null && player.isPlaying;
  const savedStartupTrack = savedStartupTrackId !== null && !hiddenTrackSet.has(savedStartupTrackId)
    ? trackMap.get(savedStartupTrackId) : null;
  const footerTrack = current ?? (!playbackRestoreComplete.current ? savedStartupTrack : null) ?? recentTracks[0] ?? null;
  const desktopLyricsOpen = !isAndroid && lyricsOpen && Boolean(footerTrack);
  useEffect(() => {
    const version = ++lyricsRequestVersion.current;
    setLyricsText(null);
    setLyricsOffsetMs(0);
    setLyricsSource(null);
    setLyricsLoading(Boolean(footerTrack));
    if (footerTrack) {
      void api
        .lyricsRead(footerTrack.id)
        .then((result) => {
          if (version !== lyricsRequestVersion.current) return;
          setLyricsText(result.text);
          setLyricsOffsetMs(result.offsetMs);
          setLyricsSource(result.source);
        })
        .catch(() => {
          if (version === lyricsRequestVersion.current) setLyricsText(null);
        })
        .finally(() => {
          if (version === lyricsRequestVersion.current) setLyricsLoading(false);
        });
    }
    return () => {
      lyricsRequestVersion.current += 1;
    };
  }, [footerTrack?.id]);
  function handleLyricsImported(trackId: number, result: LyricsData) {
    if (result.savedToFile) showToast("Lyrics saved to the audio file.");
    if (footerTrack?.id === trackId) {
      lyricsRequestVersion.current += 1;
      setLyricsText(result.text);
      setLyricsOffsetMs(result.offsetMs);
      setLyricsSource(result.source);
      setLyricsLoading(false);
    }
    setTracks((previous) =>
      previous.map((track) =>
        track.id === trackId ? { ...track, hasLyrics: true } : track,
      ),
    );
  }
  const downloadPlaybackKey = youtubeDownloads
    .map((item) => `${item.id}:${item.status}`)
    .join("|");
  useEffect(() => {
    const downloadsById = new Map(
      youtubeDownloads.map((item) => [item.id, item]),
    );
    document
      .querySelectorAll<HTMLElement>(".download-item, .mobile-download-row")
      .forEach((row) => {
        const item = downloadsById.get(row.dataset.downloadId ?? "");
        const button = row.querySelector<HTMLButtonElement>(
          ".download-art-play, .mobile-download-art > button",
        );
        if (!item || !button) return;
        const isPlaying =
          item.status === "completed" &&
          playbackSource === sourceId("download", item.id) &&
          player.isPlaying &&
          tracksForDownload(item, tracks, youtubeDirectory).some(
            (track) => track.id === player.currentTrackId,
          );
        button.dataset.playing = String(isPlaying);
        button.setAttribute(
          "aria-label",
          `${isPlaying ? "Pause" : "Play"} ${item.title}`,
        );
        button.title = isPlaying
          ? "Pause downloaded audio"
          : "Play downloaded audio";
      });
  }, [
    isAndroid,
    mobileTab,
    panelView,
    showPanel,
    downloadPlaybackKey,
    playbackSource,
    tracks,
    youtubeDirectory,
    player.currentTrackId,
    player.isPlaying,
  ]);
  const mobileSwipeNextTrack =
    player.priorityQueue
      .concat(player.queue)
      .map((id) => trackMap.get(id))
      .find((track) => track && track.id !== footerTrack?.id) ?? null;
  const mobileSwipePreviousTrack =
    recentTracks.find((track) => track.id !== footerTrack?.id) ?? null;
  useEffect(() => {
    if (current && player.isPlaying) {
      setShowPanel(true);
    }
  }, [current?.id, player.isPlaying]);
  const folders = useMemo(() => {
    const groups = new Map<string, Collection>();
    const rootsWithDirectSongs = new Set(
      availableTracks
        .filter((track) => track.folderPath === track.rootPath)
        .map((track) => track.rootPath),
    );
    for (const track of availableTracks)
      for (const folder of track.folders) {
        // Include roots only when they have direct songs, and include every music-bearing descendant.
        if (
          folder.path === track.rootPath &&
          !rootsWithDirectSongs.has(track.rootPath)
        )
          continue;
        if (!groups.has(folder.path))
          groups.set(folder.path, {
            key: folder.path,
            title: folder.name,
            subtitle: folder.path,
            tracks: [],
          });
        groups.get(folder.path)!.tracks.push(track);
      }
    return [...groups.values()].sort((a, b) =>
      compareCollectionUsage(collectionUsage, sourceId("folder", a.key), sourceId("folder", b.key)) || a.title.localeCompare(b.title));
  }, [availableTracks, collectionUsage]);
  const folderDetailKey =
    page.detail?.kind === "folder" ? page.detail.key : null;
  const selectedFolder = folderDetailKey
    ? folders.find((folder) => folder.key === folderDetailKey)
    : undefined;
  const normalizedFoldersSearch = foldersSearch.trim().toLocaleLowerCase();
  const visibleFolders = useMemo(
    () =>
      folders.filter((folder) =>
        `${folder.title} ${folder.subtitle}`
          .toLocaleLowerCase()
          .includes(normalizedFoldersSearch),
      ),
    [folders, normalizedFoldersSearch],
  );
  const albums = useMemo(() => {
    const groups = new Map<string, Collection>();
    for (const track of availableTracks) {
      const key = albumKey(track);
      if (!groups.has(key))
        groups.set(key, {
          key,
          title: track.album,
          subtitle: track.artist,
          tracks: [],
        });
      groups.get(key)!.tracks.push(track);
    }
    return [...groups.values()].sort((a, b) =>
      compareCollectionUsage(collectionUsage, sourceId("album", a.key), sourceId("album", b.key)) || a.title.localeCompare(b.title));
  }, [availableTracks, collectionUsage]);
  const artists = useMemo(() => {
    const groups = new Map<string, Collection>();
    for (const track of availableTracks) {
      if (!groups.has(track.artist))
        groups.set(track.artist, {
          key: track.artist,
          title: track.artist,
          subtitle: "",
          tracks: [],
        });
      groups.get(track.artist)!.tracks.push(track);
    }
    return [...groups.values()].sort((a, b) =>
      compareCollectionUsage(collectionUsage, sourceId("artist", a.key), sourceId("artist", b.key)) || a.title.localeCompare(b.title));
  }, [availableTracks, collectionUsage]);
  const sidebarPlaylistItems = useMemo(() => {
    const items = playlists.filter(
      (item) =>
        item.name.trim().toLocaleLowerCase() !== "youtube" &&
        item.name
          .toLocaleLowerCase()
          .includes(sidebarLibrarySearch.trim().toLocaleLowerCase()),
    );
    if (sidebarLibrarySort === "az")
      items.sort((a, b) => a.name.localeCompare(b.name));
    else items.sort((a, b) => compareCollectionUsage(collectionUsage, sourceId("playlist", a.id), sourceId("playlist", b.id)));
    return items;
  }, [playlists, sidebarLibrarySearch, sidebarLibrarySort, collectionUsage]);
  const collectionTracks = useMemo(() => {
    const detail = page.detail;
    if (page.section === "Recently Played") return recentTracks;
    if (detail?.kind === "folder")
      return availableTracks.filter((track) =>
        track.folders.some((folder) => folder.path === detail.key),
      );
    if (detail?.kind === "album")
      return availableTracks.filter((track) => albumKey(track) === detail.key);
    if (detail?.kind === "artist")
      return availableTracks.filter((track) => track.artist === detail.key);
    if (detail?.kind === "playlist")
      return (selectedPlaylist?.trackIds ?? []).flatMap((id) =>
        !hiddenTrackSet.has(id) && trackMap.get(id) ? [trackMap.get(id)!] : [],
      );
    return page.section === "Favorites"
      ? availableTracks.filter((track) => favoriteSet.has(track.id))
      : availableTracks;
  }, [
    page,
    availableTracks,
    selectedPlaylist,
    trackMap,
    favoriteSet,
    recentTracks,
    hiddenTrackSet,
  ]);
  const cloudFavoriteOnlySongs = useMemo(() => cloudFavorites.filter((song) =>
    isKnownArtist(song.artist) && !tracks.some((track) =>
      normalizeText(track.title) === normalizeText(song.title) && normalizeText(track.artist) === normalizeText(song.artist),
    ),
  ), [cloudFavorites, tracks]);
  const cloudOnlySongs = useMemo<CloudSongRow[]>(() => {
    const findLocal = (song: Pick<CloudSongRow, "title" | "artist">) => tracks.some((track) =>
      normalizeText(track.title) === normalizeText(song.title) && normalizeText(track.artist) === normalizeText(song.artist),
    );
    if (page.section === "Favorites") {
      return cloudFavoriteOnlySongs;
    }
    if (page.detail?.kind === "playlist") {
      const playlist = cloudPlaylists.find((item) => item.id === page.detail?.key);
      return (playlist?.songs ?? []).filter((song) => isKnownArtist(song.artist) && !findLocal(song)).map((song) => ({
        id: song.id,
        title: song.title,
        artist: song.artist,
        image_url: song.image_url,
        spotify_url: song.spotify_url,
        source_url: song.source_url,
      }));
    }
    return [];
  }, [page.section, page.detail, tracks, cloudPlaylists, cloudFavoriteOnlySongs]);
  const deferredInlineSearch = useDeferredValue(inlineSearch);
  const inlineSearchTerm = deferredInlineSearch.trim().toLocaleLowerCase();
  const visibleCloudOnlySongs = useMemo(() => {
    if (!inlineSearchTerm) return cloudOnlySongs;
    const query = normalizeText(inlineSearchTerm);
    return cloudOnlySongs.filter((song) => normalizeText(`${song.title} ${song.artist}`).includes(query));
  }, [cloudOnlySongs, inlineSearchTerm]);
  const collectionSongCount = collectionTracks.length + cloudOnlySongs.length;
  const cloudPlaylistExtraCounts = useMemo(() => new Map(cloudPlaylists.map((playlist) => [
    playlist.id,
    playlist.songs.filter((song) => isKnownArtist(song.artist) && !tracks.some((track) =>
      normalizeText(track.title) === normalizeText(song.title) && normalizeText(track.artist) === normalizeText(song.artist),
    )).length,
  ])), [cloudPlaylists, tracks]);
  const playlistSongCount = (playlist: Playlist) => playlist.trackIds.length + (cloudPlaylistExtraCounts.get(playlist.id) ?? 0);
  const visibleTracks = useMemo(
    () =>
      collectionTracks.filter(
        (track) =>
          !inlineSearchTerm ||
          normalizedTrackSearch.get(track.id)?.includes(inlineSearchTerm),
      ),
    [collectionTracks, inlineSearchTerm, normalizedTrackSearch],
  );
  const playlistSearchMatches = useMemo(
    () =>
      inlineSearchTerm
        ? collectionTracks
            .filter((track) =>
              normalizedTrackSearch.get(track.id)?.includes(inlineSearchTerm),
            )
            .slice(0, 8)
        : [],
    [collectionTracks, inlineSearchTerm, normalizedTrackSearch],
  );
  const collectionDurationMs = useMemo(
    () => collectionTracks.reduce((sum, track) => sum + track.durationMs, 0),
    [collectionTracks],
  );
  const currentPageSource = pageSourceId(page);
  const collectionHasCurrent = playbackSource === currentPageSource && player.currentTrackId !== null;
  const collectionShuffleActive = collectionHasCurrent
    ? player.shuffle
    : (collectionShuffle[currentPageSource] ?? false);
  const collectionPlayer = useMemo(() => collectionHasCurrent ? player : {
    ...player, currentTrackId: null, isPlaying: false,
  }, [player, collectionHasCurrent]);
  const sortedVisibleTracks = useMemo(() => {
    const sorted = [...visibleTracks];
    const compareTitle = (a: Track, b: Track) =>
      a.title.localeCompare(b.title, undefined, {
        numeric: true,
        sensitivity: "base",
      });
    if (sortBy === "titleAsc") sorted.sort(compareTitle);
    else if (sortBy === "titleDesc") sorted.sort((a, b) => compareTitle(b, a));
    else if (sortBy === "recentlyAdded")
      sorted.sort((a, b) => b.addedAt - a.addedAt || compareTitle(a, b));
    else if (sortBy === "durationAsc")
      sorted.sort((a, b) => a.durationMs - b.durationMs || compareTitle(a, b));
    else if (sortBy === "durationDesc")
      sorted.sort((a, b) => b.durationMs - a.durationMs || compareTitle(a, b));
    return sorted;
  }, [visibleTracks, sortBy]);
  const cloudVirtualTracks = useMemo(() => visibleCloudOnlySongs.map((song, index): Track => ({
    id: -(index + 1), path: "", title: song.title, artist: song.artist, album: song.album ?? "", genre: "",
    releaseDate: "", addedAt: 0, durationMs: 0, folderPath: "", folderName: "", rootPath: "", folders: [], artworkKey: null, hasLyrics: false,
  })), [visibleCloudOnlySongs]);
  const cloudSongsByTrackId = useMemo(() => {
    const cloudSongs = new Map<number, CloudSongRow>();
    cloudVirtualTracks.forEach((track, index) => {
      const song = visibleCloudOnlySongs[index];
      if (song) cloudSongs.set(track.id, song);
    });
    return cloudSongs;
  }, [cloudVirtualTracks, visibleCloudOnlySongs]);
  const activeCloudMenuSong = menu ? cloudSongsByTrackId.get(menu.track.id) : undefined;
  const mergedVisibleTracks = useMemo(() => {
    const titleOrder = (left: Track, right: Track) => left.title.localeCompare(right.title, undefined, { numeric: true, sensitivity: "base" });
    return [...sortedVisibleTracks, ...cloudVirtualTracks].sort((left, right) => {
      const titleComparison = titleOrder(left, right);
      if (sortBy === "titleAsc") return titleComparison;
      if (sortBy === "titleDesc") return -titleComparison;
      if (sortBy === "durationAsc") return left.durationMs - right.durationMs || titleComparison;
      if (sortBy === "durationDesc") return right.durationMs - left.durationMs || titleComparison;
      return right.addedAt - left.addedAt || titleComparison;
    });
  }, [sortedVisibleTracks, cloudVirtualTracks, sortBy]);
  const heading = sharedPreview?.status === "song"
    ? sharedPreview.song.title
    : sharedPreview?.status === "playlist"
      ? sharedPreview.playlist.title
      : selectedPlaylist?.name ?? page.detail?.title ?? page.section;
  const firstArt = useMemo(
    () => collectionTracks.find((track) => track.artworkKey)?.artworkKey,
    [collectionTracks],
  );
  const headingArt = useArtwork(firstArt);
  const listPage =
    Boolean(sharedPreview) ||
    Boolean(page.detail) ||
    page.section === "Songs" ||
    page.section === "Favorites" ||
    page.section === "Recently Played";
  const showAllPage =
    !listPage &&
    ["Folders", "Playlists", "Albums", "Artists"].includes(page.section);

  const globalSearchIndex = useMemo(() => {
    type SearchEntry = { searchText: string; result: GlobalSearchResult };
    const songs: SearchEntry[] = availableTracks.map((track) => ({
      searchText: normalizedTrackSearch.get(track.id) ?? "",
      result: {
        type: "Song",
        title: track.title,
        subtitle: `Song · ${track.artist}`,
        artworkKey: track.artworkKey,
        trackId: track.id,
        hasLyrics: track.hasLyrics,
      },
    }));
    const artistEntries: SearchEntry[] = artists.map((item) => ({
      searchText: item.title.toLocaleLowerCase(),
      result: {
        type: "Artist",
        title: item.title,
        subtitle: `Artist · ${item.tracks.length} ${item.tracks.length === 1 ? "song" : "songs"}`,
        artworkKey:
          item.tracks.find((track) => track.artworkKey)?.artworkKey ?? null,
        page: {
          section: "Artists",
          detail: { kind: "artist", key: item.key, title: item.title },
        },
      },
    }));
    const albumEntries: SearchEntry[] = albums.map((item) => ({
      searchText: `${item.title} ${item.subtitle}`.toLocaleLowerCase(),
      result: {
        type: "Album",
        title: item.title,
        subtitle: `Album · ${item.subtitle}`,
        artworkKey:
          item.tracks.find((track) => track.artworkKey)?.artworkKey ?? null,
        page: {
          section: "Albums",
          detail: { kind: "album", key: item.key, title: item.title },
        },
      },
    }));
    const folderEntries: SearchEntry[] = folders.map((item) => ({
      searchText: `${item.title} ${item.subtitle}`.toLocaleLowerCase(),
      result: {
        type: "Folder",
        title: item.title,
        subtitle: `Folder · ${item.tracks.length} ${item.tracks.length === 1 ? "song" : "songs"}`,
        artworkKey:
          item.tracks.find((track) => track.artworkKey)?.artworkKey ?? null,
        page: {
          section: "Home",
          detail: { kind: "folder", key: item.key, title: item.title },
        },
      },
    }));
    const playlistEntries: SearchEntry[] = playlists.map((playlist) => {
      const playlistTracks = playlist.trackIds.flatMap((id) =>
        !hiddenTrackSet.has(id) && trackMap.has(id) ? [trackMap.get(id)!] : [],
      );
      return {
        searchText:
          `${playlist.name} ${playlistTracks.map((track) => normalizedTrackSearch.get(track.id) ?? "").join(" ")}`.toLocaleLowerCase(),
        result: {
          type: "Playlist",
          title: playlist.name,
          subtitle: `Playlist · ${playlistSongCount(playlist)} ${playlistSongCount(playlist) === 1 ? "song" : "songs"}`,
          artworkKey:
            playlistTracks.find((track) => track.artworkKey)?.artworkKey ??
            null,
          page: {
            section: "Playlists",
            detail: {
              kind: "playlist",
              key: playlist.id,
              title: playlist.name,
            },
          },
        } satisfies GlobalSearchResult,
      };
    });
    return {
      songs,
      artists: artistEntries,
      albums: albumEntries,
      folders: folderEntries,
      playlists: playlistEntries,
    };
  }, [
    availableTracks,
    artists,
    albums,
    folders,
    playlists,
    cloudPlaylistExtraCounts,
    trackMap,
    normalizedTrackSearch,
    hiddenTrackSet,
  ]);
  const buildSearchResults = useCallback(
    (value: string): GlobalSearchResult[] => {
      const query = value.trim().toLocaleLowerCase();
      if (!query) return [];
      const matches = (
        entries: { searchText: string; result: GlobalSearchResult }[],
        limit: number,
      ) => {
        const found: GlobalSearchResult[] = [];
        for (const entry of entries) {
          if (entry.searchText.includes(query)) found.push(entry.result);
          if (found.length === limit) break;
        }
        return found;
      };
      return [
        ...matches(globalSearchIndex.songs, 4),
        ...matches(globalSearchIndex.artists, 2),
        ...matches(globalSearchIndex.albums, 2),
        ...matches(globalSearchIndex.folders, 2),
        ...matches(globalSearchIndex.playlists, 2),
      ];
    },
    [globalSearchIndex],
  );
  const deferredSearch = useDeferredValue(search);
  const searchResults = useMemo(
    () => buildSearchResults(deferredSearch),
    [buildSearchResults, deferredSearch],
  );
  const recentSearchResults = useMemo(
    () =>
      recentSearches.map((query) => ({
        query,
        result: buildSearchResults(query)[0] ?? null,
      })),
    [recentSearches, buildSearchResults],
  );

  const mobileNavigationRef = useRef({ openMobileDownloads, openYoutubePage, setMobileTab });
  mobileNavigationRef.current = { openMobileDownloads, openYoutubePage, setMobileTab };
  useEffect(() => {
    if (!isAndroid && !isTauri()) return;
    let unlisten: (() => void) | undefined;
    const handleAction = (action: string) => {
      if (action.startsWith("seek:")) {
        const position = Number(action.slice(5));
        if (Number.isFinite(position)) void run(() => api.seek(position));
        return;
      }
      if (action.startsWith("seek-by:")) {
        const delta = Number(action.slice(8));
        if (Number.isFinite(delta))
          void run(async () => {
            const state = await api.state();
            await api.seek(
              Math.max(0, Math.min(state.durationMs, state.positionMs + delta)),
            );
          });
        return;
      }
      switch (action) {
        case "shortcut-downloads":
          mobileNavigationRef.current.openMobileDownloads();
          break;
        case "shortcut-youtube":
          mobileNavigationRef.current.openYoutubePage();
          break;
        case "shortcut-library":
          mobileNavigationRef.current.setMobileTab("library");
          break;
        case "open-audio":
          void api
            .takeOpenedAudio()
            .then(async (paths) => {
              if (!paths.length) return;
              const scanned = await api.openAudioFiles(paths);
              playbackSourceRef.current = null;
              setPlaybackSource(null);
              setTracks(scanned);
              setPlayer(await api.state());
              setRoots((prior) => [
                ...new Set([
                  ...prior,
                  ...paths.map((path) => path.replace(/[\\/][^\\/]+$/, "")),
                ]),
              ]);
            })
            .catch((error) => setMessage(String(error)));
          break;
        case "toggle":
          void run(api.toggle);
          break;
        case "play":
          void run(() => api.setPlaying(true));
          break;
        case "pause":
          void run(() => api.setPlaying(false));
          break;
        case "previous":
          void run(api.previous);
          break;
        case "next":
          void run(api.next);
          break;
      }
    };
    if (isAndroid) {
      // Android media actions are handled by the Rust playback loop so they
      // continue to reach the audio engine while this WebView is backgrounded.
      let unlistenFavorites: (() => void) | undefined;
      let active = true;
      const receiveFavorites = (ids: number[]) => {
        if (
          !Array.isArray(ids) ||
          !ids.every((id) => Number.isSafeInteger(id) && id >= 0)
        )
          return;
        setFavorites((prior) =>
          prior.length === ids.length &&
          prior.every((id, index) => id === ids[index])
            ? prior
            : ids,
        );
      };
      const refreshPlayerState = () => {
        if (document.visibilityState !== "visible") return;
        void api
          .state()
          .then(setPlayer)
          .catch(() => {});
      };
      const refreshOnResume = () => {
        refreshPlayerState();
        if (document.visibilityState !== "visible") return;
        void api.mediaTakePendingActions().then((actions) => actions.forEach(handleAction)).catch(() => {});
        void api.mediaTakePendingShortcut().then((action) => { if (action) handleAction(action); }).catch(() => {});
        void api
          .appDataLoad()
          .then((saved) => {
            if (!active || !saved.favorites) return;
            try {
              receiveFavorites(JSON.parse(saved.favorites));
            } catch {
              /* Keep the current favorites if saved data is unreadable. */
            }
          })
          .catch(() => {});
      };
      void listen<string>("android-player-state", refreshPlayerState).then(
        (dispose) => {
          if (active) unlisten = dispose;
          else dispose();
        },
      );
      void listen<number[]>("android-favorites-changed", ({ payload }) =>
        receiveFavorites(payload),
      ).then((dispose) => {
        if (active) unlistenFavorites = dispose;
        else dispose();
      });
      document.addEventListener("visibilitychange", refreshOnResume);
      window.addEventListener("focus", refreshOnResume);
      void api.mediaTakePendingActions().then((actions) => actions.forEach(handleAction)).catch(() => {});
      void api.mediaTakePendingShortcut().then((action) => { if (action) handleAction(action); }).catch(() => {});
      return () => {
        active = false;
        unlisten?.();
        unlistenFavorites?.();
        document.removeEventListener("visibilitychange", refreshOnResume);
        window.removeEventListener("focus", refreshOnResume);
      };
    }
    void listen<string>("system-media-control", ({ payload }) =>
      handleAction(payload),
    ).then((dispose) => {
      unlisten = dispose;
    });
    return () => unlisten?.();
  }, [isAndroid, run]);
  useEffect(() => {
    // Android's Rust playback loop publishes directly to the media service,
    // including while the WebView is suspended in the background.
    if (!isTauri() || isAndroid) return;
    let active = true;
    const update = async () => {
      if (!active) return;
      try {
        const state = await api.state();
        if (!active) return;
        await api.mediaUpdate(
          current,
          state.isPlaying,
          state.durationMs,
          state.positionMs,
          currentArtworkDataUrl,
        );
      } catch {
        /* The player can start before Android creates the service. */
      }
    };
    void update();
    const timer = window.setInterval(() => {
      void update();
    }, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [
    isAndroid,
    current?.id,
    current?.title,
    current?.artist,
    currentArtworkDataUrl,
    player.isPlaying,
  ]);
  // Source identity is explicit: equal song lists still represent different collections.
  function startSource(trackIds: number[], startId: number, source: string) {
    if (!trackIds.length) return Promise.resolve();
    // Rapid taps must commit source ownership in the same order as native playback.
    const operation = playbackStartChain.current.catch(() => undefined).then(async () => {
      const before = await api.state();
      const shouldShuffle = collectionShuffle[source] ?? false;
      if (before.shuffle !== shouldShuffle) await api.shuffle();
      await api.playCollection(trackIds, startId);
      playbackSourceRef.current = source;
      setPlaybackSource(source);
      const state = await api.state();
      latestPlayerSnapshot.current = state;
      setPlayer(state);
      saveStoredData("playback-session", JSON.stringify({
        sourceId: source, currentTrackId: state.currentTrackId,
        queue: state.currentTrackId === null ? state.queue : [state.currentTrackId, ...state.queue],
        positionMs: state.positionMs, isPlaying: state.isPlaying,
      } satisfies SavedPlaybackSession));
      setCollectionUsage((prior) => ({ ...prior,
        [source]: { plays: (prior[source]?.plays ?? 0) + 1, lastPlayedAt: Date.now() },
      }));
    });
    playbackStartChain.current = operation;
    return operation;
  }
  const playCollection = (track: Track, items = sortedVisibleTracks, source = currentPageSource) => {
    if (track.id === player.currentTrackId && playbackSource === source) {
      void run(api.toggle);
      return;
    }
    void run(() => startSource(items.map((item) => item.id), track.id, source));
  };
  const collectionStartTrack = (items: Track[], source: string) => {
    if (!items.length) return null;
    const startIndex = collectionShuffle[source] && items.length > 1
      ? 1 + Math.floor(Math.random() * (items.length - 1))
      : 0;
    return items[startIndex];
  };
  const isCollectionCurrent = (item: Collection, kind: "folder" | "playlist" | "album" | "artist") =>
    player.currentTrackId !== null && playbackSource === sourceId(kind, item.key);
  const playCardCollection = (item: Collection, kind: "folder" | "playlist" | "album" | "artist") => {
    const trackIds = item.tracks.map((track) => track.id);
    if (!trackIds.length) return;
    if (isCollectionCurrent(item, kind)) void run(api.toggle);
    else {
      const source = sourceId(kind, item.key);
      const start = collectionStartTrack(item.tracks, source);
      if (start) void run(() => startSource(trackIds, start.id, source));
    }
  };
  const shuffleCollection = () => {
    // The live player wins while this collection owns the queue; toggling it
    // there also records the preference for the next time it starts.
    if (collectionHasCurrent) {
      void toggleShuffle();
      return;
    }
    setCollectionShuffle((prior) => ({
      ...prior,
      [currentPageSource]: !collectionShuffleActive,
    }));
  };
  function openTrackMenu(track: Track, event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    openTrackMenuAt(track, rect);
  }
  function openTrackMenuAt(track: Track, rect: DOMRect, queueIndex?: number) {
    setMenu({
      track,
      x: Math.max(8, Math.min(window.innerWidth - 235, rect.right - 225)),
      y: Math.max(8, Math.min(window.innerHeight - 390, rect.bottom + 5)),
      queueIndex,
    });
    setPlaylistSubmenu(false);
    setPlaylistSearch("");
    setAppMenu(false);
  }
  function openSharedLink(reference: SharedLinkReference) {
    const requestId = ++sharedPreviewRequest.current;
    setSharedDownloadBusy(false);
    setSharedPreview({ status: "loading" });
    setLyricsOpen(false);
    setSearchOpen(false);
    setAppMenu(false);
    restoreMobileTab("home");
    requestAnimationFrame(() => contentScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" }));
    const request = reference.type === "song"
      ? backend.sharedSong(reference.token)
      : backend.sharedPlaylist(reference.token);
    void request.then((share) => {
      if (requestId !== sharedPreviewRequest.current) return;
      if (share.type === "song") setSharedPreview({ status: "song", song: share });
      else setSharedPreview({ status: "playlist", playlist: share });
    }).catch(() => {
      if (requestId === sharedPreviewRequest.current) {
        setSharedPreview({ status: "error", message: "This shared link may have expired, been removed, or is invalid." });
      }
    });
  }
  function closeSharedPreview() {
    sharedPreviewRequest.current += 1;
    setSharedPreview(null);
    setSharedDownloadBusy(false);
  }
  function signInToBackend() {
    setBackendAuthError("");
    setBackendAuthBusy(true);
    void beginGoogleSignIn().then(() => {
      showToast("Finish signing in with Google in your browser.");
    }).catch((error) => {
      const friendlyMessage = googleSignInExchangeError(error);
      setBackendAuthError(friendlyMessage);
      showToast(friendlyMessage);
    }).finally(() => setBackendAuthBusy(false));
  }
  function markBackendSynced(userId: string) {
    const syncedAt = new Date().toISOString();
    setBackendLastSyncedAt(syncedAt); setBackendSyncError("");
    saveStoredData(`backend-last-synced-${userId}`, JSON.stringify(syncedAt));
  }
  async function alignBackendTimezone(user: BackendUser, settings: BackendSettings) {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Lusaka";
    if (!detected || settings.timezone === detected) return settings;
    try {
      const updated = await backend.updateSettings({ timezone: detected });
      setBackendSettings(updated);
      syncStateRef.current.backendSettings = updated;
      saveStoredData("backend-settings", JSON.stringify(updated));
      saveStoredData(`backend-settings-${user.id}`, JSON.stringify(updated));
      return updated;
    } catch {
      return settings;
    }
  }
  const latestListeningFlush = useRef(flushListeningEvents);
  latestListeningFlush.current = flushListeningEvents;
  useEffect(() => {
    if (!isTauri()) return;
    const source = playbackSource ?? "";
    const playbackSourceKind = source.includes("favorites") ? "favorites" : source.includes("playlist") ? "playlist" : source.includes("discovery") ? "discovery" : source.includes("queue") ? "queue" : "library";
    const enabled = backendUser && backendSettings?.listening_history_enabled && backendSettings.analytics_sync_enabled && !privateSessionActive;
    void api.listeningSetContext(enabled ? { ownerId: backendUser.id, deviceId: deviceNameAndPlatform().id, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", playbackSource: playbackSourceKind, playlistId: playbackSourceKind === "playlist" ? source.split(":").at(-1) ?? null : null } : null)
      .catch(() => setBackendSyncError("Listening history could not be saved. Check device storage and try again."));
  }, [backendUser?.id, backendSettings?.listening_history_enabled, backendSettings?.analytics_sync_enabled, privateSessionActive, playbackSource]);
  useEffect(() => {
    if (!isTauri()) return;
    let active = true; let stop: (() => void) | undefined;
    void listen("cloud-listening-updated", () => { void latestListeningFlush.current(); }).then((dispose) => { if (active) stop = dispose; else dispose(); });
    return () => { active = false; stop?.(); };
  }, []);
  async function openAccountDashboard() {
    if (!backendUser) {
      signInToBackend();
      return;
    }
    if (dashboardRequest.current) return;
    if (!michoplayWebsiteUrl) {
      showToast("The MichoPlay website address is not configured in this build.");
      return;
    }
    const userId = backendUser.id;
    const token = apiToken();
    dashboardRequest.current = true;
    setDashboardOpening("preparing");
    setMessage("");
    try {
      const { url } = await backend.dashboardAccessUrl();
      if (accountSessionRef.current !== userId || apiToken() !== token) return;
      const access = new URL(url);
      if (access.origin !== new URL(michoplayWebsiteUrl).origin || access.pathname !== "/dashboard/access"
          || access.username || access.password || !/^[A-Za-z0-9]{64}$/.test(access.searchParams.get("ticket") ?? "")) {
        throw new Error("Invalid dashboard access link");
      }
      setDashboardOpening("opening");
      if (isTauri()) await openUrl(access.href);
      else window.location.assign(access.href);
    } catch (error) {
      // Opener errors can contain the one-time ticket; only expose safe backend errors.
      showToast(error instanceof BackendError ? error.message : "Couldn’t open your account. Try again.");
    } finally {
      dashboardRequest.current = false;
      setDashboardOpening(null);
    }
  }
  async function syncBackendNow() {
    if (!backendUser || !backendSettings || backendSyncInFlight.current) return;
    if (!backendSettings.cloud_sync_enabled && !backendSettings.listening_history_enabled) {
      showToast("Turn on Cloud sync or Listening history in Sync & privacy first.");
      return;
    }
    backendSyncInFlight.current = true;
    setBackendSyncBusy(true);
    try {
      await latestYoutubeLibrarySync.current();
      await syncBackendLibrary(backendUser, backendSettings);
      await flushListeningEvents(true);
      if (backendUser.id !== accountSessionRef.current) return;
      if (libraryOutbox.pending(backendUser.id).length || libraryOutbox.rejected(backendUser.id).length) {
        showToast("Some changes still need attention. Open Sync issues to review them."); return;
      }
      markBackendSynced(backendUser.id);
      showToast("MichoPlay is synced.");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Couldn’t sync your MichoPlay account.");
    } finally {
      backendSyncInFlight.current = false;
      setBackendSyncBusy(false);
    }
  }
  function activateAccountLibrary(user: BackendUser | null) {
    if (isTauri()) void api.listeningSetContext(null).catch(() => undefined);
    const previous = accountSessionRef.current;
    if (previous === (user?.id ?? null)) return;
    const current = syncStateRef.current;
    saveStoredData(`account-library-${previous ?? "guest"}`, JSON.stringify({ playlists: current.playlists, favorites: current.favorites, listeningHistory: current.listeningHistory, cloudFavoriteIds: current.cloudFavoriteIds, cloudPlaylistSync: current.cloudPlaylistSync }));
    const library = stored<{ playlists: Playlist[]; favorites: number[]; listeningHistory: ListeningRecord[]; cloudFavoriteIds: typeof cloudFavoriteIds; cloudPlaylistSync: typeof cloudPlaylistSync }>(`account-library-${user?.id ?? "guest"}`, { playlists: [], favorites: [], listeningHistory: [], cloudFavoriteIds: {}, cloudPlaylistSync: {} });
    accountSessionRef.current = user?.id ?? null;
    historyPullSignature.current = null;
    setPlaylists(library.playlists); setFavorites(library.favorites); setListeningHistory(library.listeningHistory);
    setCloudPlaylists([]); setCloudFavorites([]); setCloudFavoriteIds(library.cloudFavoriteIds ?? {}); setCloudPlaylistSync(library.cloudPlaylistSync ?? {}); cloudPlaylistSyncRef.current = library.cloudPlaylistSync ?? {};
    syncStateRef.current = { ...current, ...library, cloudFavoriteIds: library.cloudFavoriteIds ?? {}, cloudPlaylistSync: library.cloudPlaylistSync ?? {}, backendSettings: null };
    setBackendSettings(null);
    for (const [key, value] of Object.entries({ playlists: library.playlists, favorites: library.favorites, "listening-history": library.listeningHistory, "cloud-playlists": [], "cloud-favorites": [], "cloud-favorite-ids": library.cloudFavoriteIds ?? {}, "cloud-playlist-sync": library.cloudPlaylistSync ?? {} })) saveStoredData(key, JSON.stringify(value));
  }
  function queueLibraryChange(change: LibraryMutation) { return queueLibraryChanges([change]); }
  async function queueLibraryChanges(changes: LibraryMutation[]) {
    const userId = accountSessionRef.current;
    const settings = syncStateRef.current.backendSettings;
    if (!userId || !settings?.cloud_sync_enabled || !settings.playlist_sync_enabled) return;
    accountPullVersion.current += 1;
    for (const change of changes) libraryOutbox.enqueue(userId, change);
    setSyncQueueVersion((value) => value + 1);
    if (libraryOutbox.rejected(userId).length) setBackendSyncError("Some changes need your attention. Open Sync issues to review them.");
    const token = apiToken();
    try {
      await libraryOutbox.flush(userId, (path, options) => backendRequest(path, { ...options, token }), () => accountSessionRef.current === userId && apiToken() === token && Boolean(syncStateRef.current.backendSettings?.cloud_sync_enabled && syncStateRef.current.backendSettings.playlist_sync_enabled));
      if (accountSessionRef.current === userId && apiToken() === token) {
        const user = savedBackendUser();
        if (user?.id === userId) await latestAccountSync.current(user, settings);
      }
    } catch { setBackendSyncError("Saved changes are waiting to sync."); showToast("Saved on this device. We’ll retry syncing when you’re connected."); }
    finally { setSyncQueueVersion((value) => value + 1); }
  }
  function retrySyncIssue(id: string, change: LibraryMutation) {
    const userId = accountSessionRef.current;
    if (!userId) return;
    const requeued = libraryOutbox.retry(userId, id, change);
    setSyncQueueVersion((value) => value + 1);
    if (requeued) void queueLibraryChanges([]);
  }
  function dismissSyncIssue(id: string) {
    const userId = accountSessionRef.current;
    if (!userId) return;
    libraryOutbox.dismiss(userId, id);
    setSyncQueueVersion((value) => value + 1);
  }
  function describeSyncIssue(change: LibraryMutation) {
    switch (change.kind) {
      case "favorite": return `${change.saved ? "Save" : "Remove"} favorite — ${change.song.title} by ${change.song.artist}`;
      case "playlist-save": return `Rename playlist to “${change.name}”`;
      case "playlist-delete": return "Delete playlist";
      case "song-add": return `Add “${change.song.title}” by ${change.song.artist} to playlist`;
      case "song-delete": return `Remove “${change.song.title}” by ${change.song.artist} from playlist`;
    }
  }
  async function flushListeningEvents(strict = false) {
    const userId = accountSessionRef.current;
    const settings = syncStateRef.current.backendSettings;
    if (listeningFlushInFlight.current) { if (strict) throw new Error("Listening history is still syncing. Please try again shortly."); return; }
    if (!userId || !settings?.listening_history_enabled || !settings.analytics_sync_enabled) return;
    if (!apiToken()) { if (strict) throw new Error("Unlock your account to sync listening history."); return; }
    const key = `account-${userId}-listening-outbox`;
    const token = apiToken();
    listeningFlushInFlight.current = true;
    try {
      while (accountSessionRef.current === userId && apiToken() === token && syncStateRef.current.backendSettings?.listening_history_enabled && syncStateRef.current.backendSettings.analytics_sync_enabled) {
        const native = isTauri() ? await api.listeningPending(userId) : [];
        const nativeEvents: ListeningEvent[] = native.filter((event) => event.ownerId === userId).map((event) => ({
          id: event.id, title: event.title, artist: event.artist, started_at: new Date(event.startedAtMs).toISOString(), ended_at: new Date(event.endedAtMs).toISOString(),
          listened_ms: event.listenedMs, duration_ms: event.durationMs, completed: event.listenedMs >= event.durationMs * .9, skipped: event.listenedMs < Math.min(30000, event.durationMs * .5), repeated: event.repeated,
          playback_source: event.playbackSource, timezone: event.timezone, device_id: event.deviceId, playlist_id: event.playlistId,
        }));
        const batch = [...nativeEvents, ...stored<ListeningEvent[]>(key, [])].slice(0, 100);
        if (!batch.length) break;
        await flushStoredData();
        const response = await backendRequest<{ data: { acknowledged_ids?: string[]; rejected?: { id: string }[]; received: number } }>("/listening/events/batch", { method: "POST", token, body: { events: batch } });
        const acknowledged = [...(response.data.acknowledged_ids ?? (response.data.received === batch.length ? batch.map((event) => event.id) : [])), ...(response.data.rejected ?? []).map((event) => event.id)];
        if (!acknowledged.length) break;
        saveStoredData(key, JSON.stringify(acknowledgeEvents(stored<ListeningEvent[]>(key, []), acknowledged)));
        await flushStoredData();
        if (isTauri()) await api.listeningAcknowledge(userId, acknowledged.filter((id) => native.some((event) => event.id === id)));
      }
    } catch (error) {
      if (strict) throw error;
      setBackendSyncError("Listening history has saved changes waiting to sync.");
    }
    finally { listeningFlushInFlight.current = false; }
  }
  async function completeBackendSignIn(code: string, flowId: string | null) {
    if (oauthCodesHandled.current.has(code)) return;
    oauthCodesHandled.current.add(code);
    let verifier: string | null;
    try { verifier = takePkceVerifier(flowId); }
    catch {
      const message = "Your sign-in session could not be opened securely. Please try again.";
      setBackendAuthError(message); setBackendAuthBusy(false); showToast(message);
      return;
    }
    if (!verifier) {
      const message = "This sign-in expired. Start again from your profile menu.";
      setBackendAuthError(message);
      setBackendAuthBusy(false);
      showToast(message);
      return;
    }
    setBackendAuthError("");
    setBackendAuthBusy(true);
    try {
      const user = await exchangeGoogleCode(code, verifier, deviceNameAndPlatform().name);
      await finishPkceFlow(flowId);
      activateAccountLibrary(user);
      setBackendUser(user);
      setBackendLastSyncedAt(stored(`backend-last-synced-${user.id}`, null));
      setBackendAuthError("");
      const [settings] = await Promise.all([
        backend.settings(),
        backend.registerDevice(deviceNameAndPlatform()),
      ]);
      setBackendSettings(settings);
        syncStateRef.current.backendSettings = settings;
      saveStoredData("backend-settings", JSON.stringify(settings));
        saveStoredData(`backend-settings-${user.id}`, JSON.stringify(settings));
      const aligned = await alignBackendTimezone(user, settings);
      await syncBackendLibrary(user, aligned);
      void flushListeningEvents();
      showToast(`Signed in as ${user.name}.`);
    } catch (error) {
      const message = googleSignInExchangeError(error);
      setBackendAuthError(message);
      showToast(message);
    } finally {
      setBackendAuthBusy(false);
    }
  }
  async function syncBackendLibrary(user: BackendUser, settings: BackendSettings, localTracks: Track[] = syncStateRef.current.tracks) {
    const token = apiToken();
    const active = () => accountSessionRef.current === user.id && apiToken() === token;
    if (!active()) return;
    if (settings.cloud_sync_enabled && settings.playlist_sync_enabled) {
    const local = syncStateRef.current;
    const localPlaylistsForMerge = stored<{ playlists: Playlist[]; favorites: number[] } | null>("account-library-guest", null);
    const marker = `backend-initial-sync-${user.id}`;
    if (!stored(marker, false)) {
      const pendingKey = `backend-guest-merge-${user.id}`;
      let mutations = stored<Record<string, unknown>[] | null>(pendingKey, null);
      if (!mutations) {
        const localPlaylists = (localPlaylistsForMerge?.playlists ?? local.playlists).filter((playlist) => playlist.name.trim().toLocaleLowerCase() !== "youtube");
        const mergeFavorites = localPlaylistsForMerge?.favorites ?? local.favorites;
        const hasLocalData = localPlaylists.length > 0 || mergeFavorites.length > 0;
        const merge = hasLocalData && window.confirm(`Sync this device’s ${localPlaylists.length} playlists and ${mergeFavorites.length} favorite songs to ${user.name}’s account?`);
        if (merge) {
          mutations = [];
          for (const playlist of localPlaylists) {
            const playlistId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(playlist.id) ? playlist.id : crypto.randomUUID();
            mutations.push({ mutation_id: crypto.randomUUID(), entity_type: "playlist", entity_id: playlistId, operation: "upsert", base_revision: 0, payload: { name: playlist.name } });
            playlist.trackIds.forEach((trackId, position) => {
              const track = localTracks.find((item) => item.id === trackId);
              if (!track || !isKnownArtist(track.artist)) return;
              mutations!.push({ mutation_id: crypto.randomUUID(), entity_type: "playlist_song", entity_id: crypto.randomUUID(), operation: "upsert", base_revision: 0, payload: { playlist_id: playlistId, title: track.title, artist: track.artist, position } });
            });
          }
          for (const trackId of mergeFavorites) {
            const track = localTracks.find((item) => item.id === trackId);
            if (track && isKnownArtist(track.artist)) mutations.push({ mutation_id: crypto.randomUUID(), entity_type: "favorite", entity_id: crypto.randomUUID(), operation: "upsert", base_revision: 0, payload: { title: track.title, artist: track.artist } });
          }
          saveStoredData(pendingKey, JSON.stringify(mutations));
        } else {
          mutations = [];
        }
      }
      if (mutations.length && apiToken()) {
        for (let offset = 0; offset < mutations.length; offset += 100) {
          if (!active()) return;
          const result = await backendRequest<{ data: { sync: { results: { status: string }[] } } }>("/sync/merge-guest", { method: "POST", token, body: { confirmed: true, mutations: mutations.slice(offset, offset + 100) } });
          if (result.data.sync.results.some((item) => item.status === "conflict")) throw new Error("Some device playlists changed in the cloud. Sync again after reviewing your library.");
        }
      }
      saveStoredData(pendingKey, "null");
      saveStoredData(marker, JSON.stringify(true));
    }

    const libraryActive = () => active() && Boolean(syncStateRef.current.backendSettings?.cloud_sync_enabled && syncStateRef.current.backendSettings.playlist_sync_enabled);
    await libraryOutbox.flush(user.id, (path, options) => backendRequest(path, { ...options, token }), libraryActive);
    if (!libraryActive()) return;
    const pullVersion = ++accountPullVersion.current;
    const [playlistResponse, favoriteResponse] = await Promise.all([
      backendRequest<{ data: CloudPlaylist[] }>("/playlists", { token }),
      backendRequest<{ data: Awaited<ReturnType<typeof backend.favorites>> }>("/favorites", { token }),
    ]);
    if (!libraryActive() || pullVersion !== accountPullVersion.current || libraryOutbox.pending(user.id).length) return;
    const remotePlaylists = playlistResponse.data;
    const remoteFavorites = favoriteResponse.data;
    const latest = syncStateRef.current;
    const reconciled = reconcileLibrary(localTracks, latest.playlists, latest.favorites, { playlists: latest.cloudPlaylistSync, favorites: latest.cloudFavoriteIds }, remotePlaylists, remoteFavorites);
    const byIdentity = new Map(localTracks.map((track) => [songIdentity(track), track.id]));
    const nextFavoriteIds: Record<string, string> = {};
    for (const song of remoteFavorites) { const id = byIdentity.get(songIdentity(song)); if (id !== undefined) nextFavoriteIds[id] = song.id; }
    const nextCloudPlaylistSync: typeof cloudPlaylistSync = {};
    for (const playlist of remotePlaylists) {
      const entries: Record<string, string> = {};
      for (const song of playlist.songs) { const id = byIdentity.get(songIdentity(song)); if (id !== undefined) entries[id] = song.id; }
      nextCloudPlaylistSync[playlist.id] = { revision: playlist.revision, entries };
    }
    setCloudPlaylists(remotePlaylists); setCloudFavorites(remoteFavorites); setCloudFavoriteIds(nextFavoriteIds);
    setFavorites(reconciled.favorites); setPlaylists(reconciled.playlists); setCloudPlaylistSync(nextCloudPlaylistSync);
    cloudPlaylistSyncRef.current = nextCloudPlaylistSync;
    syncStateRef.current = { ...latest, ...reconciled, cloudFavoriteIds: nextFavoriteIds, cloudPlaylistSync: nextCloudPlaylistSync };
    for (const [key, value] of Object.entries({ "cloud-playlists": remotePlaylists, "cloud-favorites": remoteFavorites, "cloud-favorite-ids": nextFavoriteIds, "cloud-playlist-sync": nextCloudPlaylistSync })) saveStoredData(key, JSON.stringify(value));
    }
    else {
      setCloudPlaylists([]);
      setCloudFavorites([]);
      saveStoredData("cloud-playlists", "[]");
      saveStoredData("cloud-favorites", "[]");
    }
    if (settings.listening_history_enabled) {
      try {
        const identity = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
        // Index the library once. Scanning every track per event re-normalized both sides on each
        // comparison, which pinned the main thread for seconds on large libraries. First match wins,
        // matching the scan this replaces.
        const trackByIdentity = new Map<string, Track>();
        for (const track of localTracks) {
          const key = `${identity(track.title)}\0${identity(track.artist)}`;
          if (!trackByIdentity.has(key)) trackByIdentity.set(key, track);
        }
        const historyByTrack = new Map<number, ListeningRecord>();
        let cursor: string | null = null;
        let signature: string | null = null;
        for (let pageNumber = 0; pageNumber < 20; pageNumber += 1) {
          const page: { data: import("../lib/backend").RemoteListeningEvent[]; next_cursor: string | null } = await backendRequest(`/listening/history${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`, { token });
          if (!active()) return;
          if (pageNumber === 0) {
            // Newest event unchanged and the same library to match against, so re-walking every page
            // would merge the identical result. Only committed after a full walk succeeds.
            signature = `${page.data[0]?.started_at ?? ""}\0${localTracks.length}`;
            if (signature === historyPullSignature.current) break;
          }
          for (const event of page.data) {
            const track = trackByIdentity.get(`${identity(event.title)}\0${identity(event.artist)}`);
            if (!track) continue;
            const time = new Date(event.started_at).getTime();
            const existing = historyByTrack.get(track.id);
            historyByTrack.set(track.id, {
              trackId: track.id,
              lastPlayedAt: Math.max(existing?.lastPlayedAt ?? 0, time),
              playCount: (existing?.playCount ?? 0) + 1,
              positionMs: time >= (existing?.lastPlayedAt ?? 0) ? event.listened_ms : existing?.positionMs ?? 0,
              durationMs: event.duration_ms,
            });
          }
          if (!page.next_cursor || !page.data.length || page.next_cursor === cursor) break;
          cursor = page.next_cursor;
        }
        historyPullSignature.current = signature;
        if (historyByTrack.size) {
          setListeningHistory((current) => {
            const merged = new Map(current.map((entry) => [entry.trackId, entry]));
            for (const [trackId, remote] of historyByTrack) {
              const local = merged.get(trackId);
              merged.set(trackId, {
                ...remote,
                playCount: Math.max(remote.playCount, local?.playCount ?? 0),
                lastPlayedAt: Math.max(remote.lastPlayedAt, local?.lastPlayedAt ?? 0),
                positionMs: local?.lastPlayedAt && local.lastPlayedAt > remote.lastPlayedAt ? local.positionMs : remote.positionMs,
              });
            }
            return [...merged.values()].sort((a, b) => b.lastPlayedAt - a.lastPlayedAt).slice(0, 500);
          });
        }
      } catch { throw new Error("Cloud listening history could not be refreshed. Your local history is safe; try syncing again."); }
    }
    if (!active()) return;
  }
  const latestAccountSync = useRef(syncBackendLibrary);
  latestAccountSync.current = syncBackendLibrary;
  useEffect(() => {
    if (!backendUser || !backendSettings || (!backendSettings.cloud_sync_enabled && !backendSettings.listening_history_enabled)) return;
    void flushListeningEvents();
    let active = true;
    const syncWhenAvailable = () => {
      if (!active || !navigator.onLine || document.visibilityState !== "visible" || backendSyncInFlight.current) return;
      backendSyncInFlight.current = true;
      void latestAccountSync.current(backendUser, backendSettings)
        .then(async () => {
          await flushListeningEvents(true);
          if (accountSessionRef.current === backendUser.id && !libraryOutbox.pending(backendUser.id).length && !libraryOutbox.rejected(backendUser.id).length) markBackendSynced(backendUser.id);
        })
        .catch(() => { setBackendSyncError("Some changes are waiting to sync. Please try again."); })
        .finally(() => {
          backendSyncInFlight.current = false;
          if (active) void flushListeningEvents();
        });
    };
    const timer = window.setInterval(syncWhenAvailable, 60_000);
    window.addEventListener("online", syncWhenAvailable);
    document.addEventListener("visibilitychange", syncWhenAvailable);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("online", syncWhenAvailable);
      document.removeEventListener("visibilitychange", syncWhenAvailable);
    };
  }, [backendUser?.id, backendSettings?.cloud_sync_enabled, backendSettings?.playlist_sync_enabled, backendSettings?.listening_history_enabled, backendSettings?.analytics_sync_enabled]);
  async function createCloudPlaylist(playlist: Playlist, discovery?: { trackId: number; metadata: { url?: string; artwork?: string; spotify_url?: string } }) {
    const changes: LibraryMutation[] = [{ kind: "playlist-save", playlistId: playlist.id, name: playlist.name, create: true }];
    for (const [position, trackId] of playlist.trackIds.entries()) {
      const track = syncStateRef.current.tracks.find((item) => item.id === trackId);
      if (!track || !isKnownArtist(track.artist)) continue;
      const metadata = discovery?.trackId === trackId ? discovery.metadata : undefined;
      changes.push({ kind: "song-add", playlistId: playlist.id, entryId: crypto.randomUUID(), position, song: { title: track.title, artist: track.artist, ...(metadata ? { source_url: metadata.url, image_url: metadata.artwork, spotify_url: metadata.spotify_url } : {}) } });
    }
    await queueLibraryChanges(changes);
  }
  async function addCloudPlaylistTrack(playlist: Playlist, track: Track, position: number, discovery?: { url?: string; artwork?: string; spotify_url?: string }) {
    if (!isKnownArtist(track.artist)) return;
    await queueLibraryChange({ kind: "song-add", playlistId: playlist.id, entryId: crypto.randomUUID(), position, song: { title: track.title, artist: track.artist, ...(discovery ? { source_url: discovery.url, image_url: discovery.artwork, spotify_url: discovery.spotify_url } : {}) } });
  }
  async function removeCloudPlaylistTrack(playlist: Playlist, track: Track) {
    await queueLibraryChange({ kind: "song-delete", playlistId: playlist.id, song: { title: track.title, artist: track.artist } });
  }
  async function signOutOfBackend() {
    setBackendAuthBusy(true);
    activateAccountLibrary(null);
    try {
      await backend.logout();
    } catch {
      // Clear the local session even when the device is offline.
    }
    await clearBackendSession().catch(() => showToast("Couldn’t remove the saved session. Unlock your system keyring and try again."));
    setBackendUser(null);
    setBackendSettings(null);
    setBackendLastSyncedAt(null);
    setCloudFavoriteIds({});
    saveStoredData("cloud-favorite-ids", "{}");
    setCloudFavorites([]);
    setCloudPlaylists([]);
    saveStoredData("cloud-favorites", "[]");
    saveStoredData("cloud-playlists", "[]");
    cloudPlaylistSyncRef.current = {};
    setCloudPlaylistSync({});
    saveStoredData("cloud-playlist-sync", "{}");
    saveStoredData("backend-settings", "null");
    setBackendAuthBusy(false);
    showToast("Signed out of MichoPlay.");
  }
  async function updateBackendSettings(changes: Partial<BackendSettings>) {
    if (!backendUser) {
      signInToBackend();
      return;
    }
    setBackendAuthBusy(true);
    try {
      const settings = await backend.updateSettings(changes);
      setBackendSettings(settings);
        syncStateRef.current.backendSettings = settings;
      saveStoredData("backend-settings", JSON.stringify(settings));
        saveStoredData(`backend-settings-${backendUser.id}`, JSON.stringify(settings));
      if (changes.listening_history_enabled === false || changes.analytics_sync_enabled === false) {
        saveStoredData(`account-${backendUser.id}-listening-outbox`, "[]");
      }
      if (settings.cloud_sync_enabled && settings.playlist_sync_enabled) await syncBackendLibrary(backendUser, settings);
      else {
        setCloudFavorites([]);
        setCloudPlaylists([]);
        saveStoredData("cloud-favorites", "[]");
        saveStoredData("cloud-playlists", "[]");
      }
      if (settings.listening_history_enabled && settings.analytics_sync_enabled) void flushListeningEvents();
      showToast("Account settings saved.");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not save account settings.");
    } finally {
      setBackendAuthBusy(false);
    }
  }
  async function shareMichoPlay() {
    const title = "MichoPlay";
    const text =
      "Check out MichoPlay, a free music player for Android, Windows, macOS, and Linux.";
    if (isAndroid && isTauri()) {
      try {
        await api.shareText(title, text, michoplayWebsiteUrl);
        return;
      } catch {
        // Continue with the browser share API or clipboard fallback when the
        // native Android share activity is unavailable.
      }
    }
    const details = { title, text, url: michoplayWebsiteUrl };
    if (navigator.share) {
      try {
        await navigator.share(details);
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
      }
    }
    try {
      await navigator.clipboard.writeText(text + "\n\n" + michoplayWebsiteUrl);
      showToast("MichoPlay website copied to the clipboard.");
    } catch {
      setMessage(
        "Copy this message to share MichoPlay: " +
          text +
          " " +
          michoplayWebsiteUrl,
      );
    }
  }
  async function handOffShareLink(title: string, text: string, url: string) {
    if (isAndroid && isTauri()) {
      try {
        await api.shareText(title, text, url);
        return;
      } catch {
        // Fall through to the web share or clipboard path if the Android share sheet is unavailable.
      }
    }
    if (navigator.share) {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    await navigator.clipboard.writeText(`${text}\n\n${url}`);
    showToast("Share link copied to the clipboard.");
  }
  async function shareSong(track: Track) {
    setMenu(null);
    if (!isKnownArtist(track.artist)) {
      showToast("Add a valid artist before sharing this song.");
      return;
    }
    try {
      const url = await shareLinks.song(track);
      await handOffShareLink(track.title, `Listen to ${track.title} by ${track.artist} on MichoPlay.`, url);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not share this song.");
    }
  }
  async function sharePlaylist(playlist: Playlist) {
    setPlaylistActionsOpen(false);
    const songs = playlist.trackIds.flatMap((id) => {
      const track = trackMap.get(id);
      return track && !hiddenTrackSet.has(id) && isKnownArtist(track.artist) ? [{ title: track.title, artist: track.artist }] : [];
    });
    const excludedUnknownArtists = playlist.trackIds.filter((id) => {
      const track = trackMap.get(id);
      return track && !hiddenTrackSet.has(id) && !isKnownArtist(track.artist);
    }).length;
    if (!songs.length) {
      showToast("This playlist has no songs with a known artist to share.");
      return;
    }
    if (excludedUnknownArtists) showToast(`Skipped ${excludedUnknownArtists} ${excludedUnknownArtists === 1 ? "song" : "songs"} with unknown artists.`);
    try {
      const url = await shareLinks.playlist(playlist.name, songs);
      await handOffShareLink(playlist.name, `Listen to the playlist ${playlist.name} on MichoPlay.`, url);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not share this playlist.");
    }
  }
  function openAboutUrl(url: string) {
    void openUrl(url).catch((error) =>
      setMessage(`Could not open the link: ${String(error)}`),
    );
  }
  function newPlaylist(target?: Track, playlist?: Playlist) {
    setDialog({ target, playlist });
    setPlaylistName(playlist?.name ?? "");
    setMenu(null);
  }
  function newPlaylistFromFolder(folder: Collection) {
    const folderTracks = folder.tracks.filter(
      (track) => !hiddenTrackSet.has(track.id),
    );
    setDialog({ tracks: folderTracks, sourceTitle: folder.title });
    setPlaylistName(folder.title);
    setPlaylistActionsOpen(false);
    setMenu(null);
  }
  function savePlaylist() {
    const name = playlistName.trim();
    if (!name || !dialog) return;
    if (dialog.playlist) {
      setPlaylists((prior) =>
        prior.map((item) =>
          item.id === dialog.playlist!.id ? { ...item, name } : item,
        ),
      );
      void queueLibraryChange({ kind: "playlist-save", playlistId: dialog.playlist.id, name, create: false });
    } else {
      const playlist: Playlist = {
        id: crypto.randomUUID(),
        name,
        trackIds: dialog.target
          ? [dialog.target.id]
          : [...new Set(dialog.tracks?.map((track) => track.id) ?? [])],
      };
      setPlaylists((prior) => [...prior, playlist]);
      void createCloudPlaylist(playlist);
      rememberPlaylistUse(playlist.id);
      if (!dialog.target) {
        navigate({
          section: "Playlists",
          detail: { kind: "playlist", key: playlist.id, title: name },
        });
      }
    }
    setDialog(null);
  }
  function addToPlaylist(playlist: Playlist, track: Track, discovery?: { url?: string; artwork?: string; spotify_url?: string }) {
    const isNewTrack = !playlist.trackIds.includes(track.id);
    setPlaylists((prior) =>
      prior.map((item) =>
        item.id === playlist.id && !item.trackIds.includes(track.id)
          ? { ...item, trackIds: [...item.trackIds, track.id] }
          : item,
      ),
    );
    if (isNewTrack) void addCloudPlaylistTrack(playlist, track, playlist.trackIds.length, discovery);
    rememberPlaylistUse(playlist.id);
    setMenu(null);
    setPlaylistPicker(null);
    setPlaylistSubmenu(false);
    setPlaylistSearch("");
    showToast(
      isNewTrack
        ? `Added to ${playlist.name}.`
        : `“${track.title}” is already in ${playlist.name}.`,
    );
  }
  function rememberPlaylistUse(playlistId: string) {
    setPlaylistUsage((prior) => {
      const next = { ...prior, [playlistId]: Date.now() };
      saveStoredData("playlist-usage", JSON.stringify(next));
      return next;
    });
  }
  /** The playlists you add to most recently are the ones you reach for again. */
  const matchingPlaylists = useMemo(() => {
    const term = playlistSearch.trim().toLocaleLowerCase();
    return [...playlists]
      .sort(
        (left, right) =>
          (playlistUsage[right.id] ?? 0) - (playlistUsage[left.id] ?? 0) ||
          left.name.localeCompare(right.name, undefined, {
            numeric: true,
            sensitivity: "base",
          }),
      )
      .filter((item) => !term || item.name.toLocaleLowerCase().includes(term));
  }, [playlists, playlistUsage, playlistSearch]);
  function openDetail(
    section: Section,
    kind: Detail["kind"],
    item: Collection,
  ) {
    navigate({ section, detail: { kind, key: item.key, title: item.title } });
  }
  function rememberSearch(query: string) {
    const normalized = query.trim();
    if (!normalized) return;
    const next = [
      normalized,
      ...recentSearches.filter(
        (item) => item.toLocaleLowerCase() !== normalized.toLocaleLowerCase(),
      ),
    ].slice(0, 8);
    setRecentSearches(next);
    saveStoredData("recent-searches", JSON.stringify(next));
  }
  function chooseSearchResult(result: GlobalSearchResult) {
    rememberSearch(search || result.title);
    if (result.trackId !== undefined) {
      setSearchOpen(true);
      if (result.trackId === player.currentTrackId && playbackSource === sourceId("search")) void run(api.toggle);
      else void run(() => startSource([result.trackId!], result.trackId!, sourceId("search")));
    } else if (result.page) {
        navigate(result.page);
    }
  }
  function openSearchResultMenu(
    result: GlobalSearchResult,
    event: MouseEvent<HTMLButtonElement>,
  ) {
    const track =
      result.trackId === undefined ? null : trackMap.get(result.trackId);
    if (!track) return;
    openTrackMenu(track, event);
  }
  const playCounts = useMemo(
    () =>
      new Map(
        listeningHistory.map((entry) => [entry.trackId, entry.playCount]),
      ),
    [listeningHistory],
  );
  const rows = (_items: Track[], emptyTitle = "No songs here") => (
    <TrackRows
      items={mergedVisibleTracks}
      player={collectionPlayer}
      favorites={favoriteSet}
      compact={compact}
      rowHeight={isAndroid ? 64 : undefined}
      playCounts={playCounts}
      showPlayCount={page.section === "Recently Played"}
      onPlay={(track) => { if (track.id > 0) playCollection(track, sortedVisibleTracks); }}
      onFavorite={toggleFavorite}
      onMenu={openTrackMenu}
      cloudSongs={cloudSongsByTrackId}
      downloads={youtubeDownloads}
      cloudDownloadBusy={sharedDownloadBusy}
      cloudDownloadPending={pendingCloudDownload}
      onDownloadCloudSong={(song) => void downloadSharedSong(song)}
      onCloudDownloadControl={(id, action) => { void controlYoutubeDownload(id, action); }}
      emptyTitle={
        scanning
          ? "Scanning music…"
          : search || inlineSearch
            ? "No results"
            : emptyTitle
      }
      emptyMessage={
        scanning
          ? "Reading local audio and artwork."
          : search || inlineSearch
            ? "Try another search."
            : page.section === "Favorites"
              ? "Save songs with the heart in their action menu."
              : page.section === "Recently Played"
                ? "Songs will appear here after you play them."
                : page.detail?.kind === "playlist"
                  ? "Add songs to this playlist from your library."
                  : "Add a music folder to get started."
      }
      emptyAction={
        !scanning &&
        !search &&
        !inlineSearch &&
        selectedPlaylist &&
        selectedPlaylist.name.toLocaleLowerCase() !== "youtube" ? (
          <button
            className="primary-button playlist-add-songs"
            onClick={() => {
              setAddSongsPlaylistId(selectedPlaylist.id);
              setAddSongsSelected([]);
              setAddSongsSearch("");
              setAddSongsVisibleLimit(100);
            }}
          >
            <Plus size={15} />
            Add songs
          </button>
        ) : undefined
      }
    />
  );
  const globalSearchContent = !searchOpen || isAndroid ? null : search.trim() ? (
    <>
      {!isAndroid &&
        isTauri() &&
        globalYoutubeSearchEnabled &&
        search.trim().length >= 2 && (
          <section className="global-search-group global-youtube-search-group">
            <h2>YouTube</h2>
            {globalYoutubeSearching ? (
              Array.from({ length: 3 }, (_, index) => (
                <div className="global-search-youtube-skeleton" key={index}>
                  <span />
                  <i />
                  <i />
                </div>
              ))
            ) : globalYoutubeError ? (
              <p className="global-search-status" role="status">
                {globalYoutubeError}
              </p>
            ) : globalYoutubeResults.length ? (
              <>
                <div
                  className="global-youtube-results-scroll"
                  role="region"
                  aria-label="YouTube search results"
                >
                  {globalYoutubeResults
                    .slice(0, globalYoutubeVisibleLimit)
                    .map((result) => (
                      <div
                        className="global-youtube-result-row"
                        key={result.id}
                      >
                        <button
                          className="global-search-result global-youtube-result"
                          role="option"
                          aria-label={`Download ${result.title} from YouTube`}
                          onClick={(event) =>
                            requestYoutubeDownload(
                              result,
                              search,
                              event.currentTarget.getBoundingClientRect(),
                            )
                          }
                        >
                          {result.thumbnail ? (
                            <img
                              className="cover global-search-cover"
                              src={result.thumbnail}
                              alt=""
                              loading="lazy"
                            />
                          ) : (
                            <span className="cover global-search-cover global-youtube-placeholder">
                              <Youtube size={18} />
                            </span>
                          )}
                          <span className="search-result-copy">
                            <strong>{result.title}</strong>
                            <small>
                              {result.hasLyrics && <LyricsBadge />}
                              YouTube ·{" "}
                              {result.isPlaylist
                                ? "Playlist"
                                : `${result.durationSeconds == null ? "Audio" : durationLabel(result.durationSeconds)} · ${youtubeResultSize(result)}`}
                            </small>
                          </span>
                        </button>
                        {!globalYoutubeDownloadRequested.includes(result.url) &&
                          !youtubeDownloads.some(
                            (download) =>
                              download.url === result.url &&
                              !["failed", "cancelled"].includes(
                                download.status,
                              ),
                          ) && (
                            <button
                              className="global-youtube-download"
                              aria-label={`Download ${result.title}`}
                              title="Download audio"
                              onClick={(event) =>
                                requestYoutubeDownload(
                                  result,
                                  search,
                                  event.currentTarget.getBoundingClientRect(),
                                )
                              }
                            >
                              <Download size={16} />
                            </button>
                          )}
                      </div>
                    ))}
                </div>
                {globalYoutubeHasMore && (
                  <button
                    className="youtube-load-more global-youtube-load-more"
                    disabled={globalYoutubeLoadingMore}
                    onClick={() => void globalYoutubeSearch.loadMore()}
                  >
                    {globalYoutubeLoadingMore
                      ? "Loading YouTube results…"
                      : "Load more"}
                  </button>
                )}
              </>
            ) : !globalYoutubeSearching && !globalYoutubeError ? (
              <p className="global-search-status">No YouTube matches.</p>
            ) : null}
          </section>
        )}
      {searchResults.length ? (
        ["Song", "Artist", "Album", "Folder", "Playlist"].map((type) => {
          const group = searchResults.filter((result) => result.type === type);
          return group.length ? (
            <section className="global-search-group" key={type}>
              <h2>{type === "Song" ? "Songs" : `${type}s`}</h2>
              {group.map((result) => (
                <GlobalSearchResultButton
                  key={`${result.type}-${result.title}-${result.subtitle}`}
                  result={result}
                  onClick={() => chooseSearchResult(result)}
                  onMenu={result.type === "Song" ? (event) => openSearchResultMenu(result, event) : undefined}
                  isPlaying={
                    playbackSource === sourceId("search") && result.trackId === player.currentTrackId && player.isPlaying
                  }
                  showPlayHover={false}
                />
              ))}
            </section>
          ) : null;
        })
      ) : null}
    </>
  ) : recentSearchResults.length ? (
    <section className="global-search-group">
      <div className="global-search-heading">
        <h2>Recent searches</h2>
        <button
          onClick={() => {
            setRecentSearches([]);
            saveStoredData("recent-searches", "[]");
          }}
        >
          Clear
        </button>
      </div>
      {recentSearchResults.map(({ query, result }) =>
        result ? (
          <GlobalSearchResultButton
            key={query}
            result={result}
            onClick={() => {
              setSearch(query);
              setSearchOpen(true);
            }}
            onMenu={
              result.type === "Song"
                ? (event) => openSearchResultMenu(result, event)
                : undefined
            }
            showPlayHover={false}
          />
        ) : (
          <button
            className="global-search-result recent-query"
            key={query}
            role="option"
            onClick={() => {
              setSearch(query);
              setSearchOpen(true);
            }}
          >
            <span className="search-result-symbol">
              <Search size={17} />
            </span>
            <span className="search-result-copy">
              <strong>{query}</strong>
              <small>Recent search</small>
            </span>
          </button>
        ),
      )}
    </section>
  ) : (
    <div className="global-search-empty">
      <strong>Search your library</strong>
      <span>Find songs, artists, albums, folders, and playlists.</span>
    </div>
  );

  const submenuPlacement =
    menu && !isAndroid ? playlistSubmenuPlacement(menu.x) : "";
  const updatePromptOpen = Boolean(
    availableUpdate && deferredUpdatePrompt !== availableUpdate,
  );
  const deferUpdatePrompt = () => {
    if (availableUpdate) setDeferredUpdatePrompt(availableUpdate);
  };
  const openUpdateDownload = () => {
    void openUrl(michoplayWebsiteUrl)
      .then(deferUpdatePrompt)
      .catch((error) => {
        setMessage(`Could not open the MichoPlay website: ${String(error)}`);
        deferUpdatePrompt();
      });
  };
  return (
    <main
      ref={appFrameRef}
      className={`app-frame ${compact ? "compact" : ""} ${
        isAndroid ? "android-app" : "desktop-app"
      } ${isAndroid && mobilePlayerOpen ? "mobile-player-open" : ""}`}
      style={
        {
          "--sidebar-width": `${sidebarWidth}px`,
          "--panel-width": `${panelWidth}px`,
        } as CSSProperties
      }
    >
      <EyePauseTracker active={player.isPlaying} fullMode={fullMode} />
      <svg className="mobile-svg-defs" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient
            id="michoplay-brand-gradient"
            x1="0%"
            y1="0%"
            x2="100%"
            y2="100%"
          >
            <stop offset="0%" stopColor="#f5c6be" />
            <stop offset="64%" stopColor="#f5eee8" />
            <stop offset="100%" stopColor="#d8eee4" />
          </linearGradient>
        </defs>
      </svg>
      {!isAndroid && (
        <input
          ref={importInput}
          className="audio-import-input"
          type="file"
          accept="audio/*,.mp3,.flac,.wav,.ogg,.opus,.m4a,.aac,.aiff,.aif"
          multiple
          aria-label="Choose audio files"
          onChange={(event) => {
            const files = [...(event.currentTarget.files ?? [])];
            event.currentTarget.value = "";
            void importAudioFiles(files);
          }}
        />
      )}
      <aside className="sidebar" aria-label="Main navigation">
        <button className="brand" onClick={() => navigate({ section: "Home" })}>
          <span className="brand-mark">
            <AudioLines size={19} />
          </span>
          <span>
            Micho<span className="brand-light">Play</span>
          </span>
        </button>
        <nav className="nav-list" aria-label="Library">
          {navigation.map(({ label, icon: Icon }) => (
            <Fragment key={label}>
              <button
                className={`nav-item ${page.section === label && !(label === "Playlists" && isYoutubePlaylist) ? "active" : ""}`}
                aria-label={label}
                title={label}
                aria-current={
                  page.section === label &&
                  !(label === "Playlists" && isYoutubePlaylist)
                    ? "page"
                    : undefined
                }
                onClick={() => {
                  setSearch("");
                  navigate({ section: label });
                }}
              >
                <Icon size={18} />
                <span>{label}</span>
              </button>
              {label === "Favorites" && !isAndroid && (
                <button
                  className={`nav-item ${isYoutubePlaylist ? "active" : ""}`}
                  aria-label="YouTube"
                  title="YouTube"
                  aria-current={isYoutubePlaylist ? "page" : undefined}
                  onClick={() => {
                    const youtube = youtubePlaylist ?? {
                      id: "michoplay-youtube",
                      name: "YouTube",
                      trackIds: [],
                    };
                    if (!youtubePlaylist)
                      setPlaylists((prior) =>
                        prior.some(
                          (item) =>
                            item.name.trim().toLocaleLowerCase() === "youtube",
                        )
                          ? prior
                          : [youtube, ...prior],
                      );
                    setSearch("");
                    navigate({
                      section: "Playlists",
                      detail: {
                        kind: "playlist",
                        key: youtube.id,
                        title: youtube.name,
                      },
                    });
                  }}
                >
                  <Youtube size={18} />
                  <span>YouTube</span>
                </button>
              )}
              {label === "Favorites" && (
                <button className={`nav-item ${page.section === "Discover" ? "active" : ""}`}
                  aria-label="Discover" title="Discover" aria-current={page.section === "Discover" ? "page" : undefined}
                  onClick={openDiscoverPage}><Compass size={18} /><span>Discover</span></button>
              )}
              {label === "Favorites" && (
                <button
                  className={`nav-item ${page.section === "Spotify" ? "active" : ""}`}
                  aria-label="Spotify"
                  title="Spotify"
                  aria-current={page.section === "Spotify" ? "page" : undefined}
                  onClick={openSpotifyPage}
                >
                  <Disc3 size={18} />
                  <span>Spotify</span>
                </button>
              )}
            </Fragment>
          ))}
        </nav>
        <div className="sidebar-rule" />
        <div className="library-heading">
          <span className="side-label">Your Library</span>
          <div className="library-heading-actions">
            <button
              className="icon-button small"
              aria-label="Make playlist"
              title="Make playlist"
              onClick={() => newPlaylist()}
            >
              <Plus size={15} />
            </button>
            <button
              className="icon-button small"
              aria-label="Open playlists"
              title="Open playlists"
              onClick={() => navigate({ section: "Playlists" })}
            >
              <Maximize2 size={12} />
            </button>
          </div>
        </div>
        <div className="library-tools">
          <label className="library-search">
            <Search size={16} />
            <input
              aria-label="Search your library"
              placeholder="Search"
              value={sidebarLibrarySearch}
              onChange={(event) => setSidebarLibrarySearch(event.target.value)}
            />
            {sidebarLibrarySearch && (
              <button
                aria-label="Clear library search"
                onClick={() => setSidebarLibrarySearch("")}
              >
                <X size={13} />
              </button>
            )}
          </label>
          <button
            className="library-sort"
            aria-label={`Sort ${sidebarLibrarySort === "frequent" ? "frequently played" : "alphabetically"}; click to change`}
            title="Change sort order"
            onClick={() =>
              setSidebarLibrarySort((value) =>
                value === "frequent" ? "az" : "frequent",
              )
            }
          >
            <span>{sidebarLibrarySort === "frequent" ? "Frequently played" : "A–Z"}</span>
            <List size={16} />
          </button>
        </div>
        <div className="sidebar-playlists" aria-live="polite">
          {sidebarPlaylistItems.map((playlist) => {
            const firstTrack = playlist.trackIds
              .map((id) => trackMap.get(id))
              .find((track): track is Track => Boolean(track));
            const selected = selectedPlaylist?.id === playlist.id;
            return (
              <button
                key={playlist.id}
                className={`library-item ${selected ? "selected" : ""}`}
                onClick={() =>
                  navigate({
                    section: "Playlists",
                    detail: {
                      kind: "playlist",
                      key: playlist.id,
                      title: playlist.name,
                    },
                  })
                }
              >
                {firstTrack ? (
                  <Cover
                    className="library-item-art"
                    keys={[firstTrack.artworkKey]}
                  />
                ) : (
                  <span className="library-item-placeholder">
                    <ListMusic size={20} />
                  </span>
                )}
                <span className="library-item-copy">
                  <strong>{playlist.name}</strong>
                  <small className="library-item-meta">
                    <ListMusic size={12} />
                    <span className="library-item-count">
                      {playlistSongCount(playlist)}{" "}
                      {playlistSongCount(playlist) === 1 ? "song" : "songs"}
                    </span>
                  </small>
                </span>
              </button>
            );
          })}
          {!sidebarPlaylistItems.length && (
            <div className="library-empty">
              {sidebarLibrarySearch
                ? "No matching playlists"
                : "Create a playlist to keep songs together."}
            </div>
          )}
        </div>
      </aside>
      <div
        className="resize-handle sidebar-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        onPointerDown={(event) => startResize("sidebar", event)}
      />
      <section className="workspace">
        {isAndroid &&
          !mobilePlayerOpen &&
          page.section !== "Settings" &&
          !(["Spotify", "Discover"].includes(page.section) && mobileTab === "home") &&
          !(listPage && (mobileTab === "home" || mobileTab === "youtube")) && (
            <header className="mobile-header">
              <div className="mobile-header-title">
                {showAllPage ? (
                  <button
                    className="mobile-header-back"
                    aria-label="Go back"
                    onClick={() => history.index > 0 ? travel(-1) : navigate({ section: "Home" })}
                  >
                    <ChevronLeft size={24} />
                  </button>
                ) : (
                  <span className="brand-mark">
                    <AudioLines size={19} />
                  </span>
                )}
                <h1>
                  {mobileTab === "downloads"
                    ? "Downloads"
                    : page.section === "Home"
                      ? mobileTab === "home"
                        ? "MichoPlay"
                        : mobileTab === "search"
                          ? "Search"
                          : mobileTab === "youtube"
                            ? "YouTube"
                            : "Your Library"
                      : page.section}
                </h1>
              </div>
              <div className="mobile-header-actions">
                {mobileTab === "home" && (
                  <button
                    className="mobile-icon-button"
                    aria-label="Add root folder"
                    title="Add root folder"
                    disabled={scanning}
                    onClick={chooseLibrarySource}
                  >
                    <Plus size={24} />
                  </button>
                )}
                {mobileTab === "home" && (
                  <button
                    className="mobile-icon-button"
                    aria-label="Search music"
                    onClick={() => {
                      setMobileTab("search");
                      setSearch("");
                    }}
                  >
                    <Search size={24} />
                  </button>
                )}
                {mobileTab === "library" && (
                  <button
                    className="mobile-icon-button"
                    aria-label="Create playlist or import music"
                    onClick={() => setMobileLibraryActionsOpen(true)}
                  >
                    <Plus size={25} />
                  </button>
                )}
                {mobileTab === "youtube" && (
                  <button
                    className="mobile-icon-button"
                    aria-label="Search YouTube"
                    onClick={() => {
                      setMobileTab("search");
                      setSearch("");
                    }}
                  >
                    <Search size={24} />
                  </button>
                )}
                <ProfileMenu
                  onSettings={() => navigate({ section: "Settings" })}
                  onRecents={() => navigate({ section: "Home" })}
                  supportUrl={michoplayGithubUrl}
                  user={backendUser}
                  settings={backendSettings}
                  authBusy={backendAuthBusy}
                  dashboardBusy={dashboardOpening !== null}
                  authError={backendAuthError}
                  lastSyncedAt={backendLastSyncedAt}
                  syncError={backendSyncError}
                  syncIssueCount={backendUser ? libraryOutbox.rejected(backendUser.id).length : 0}
                  onReviewSyncIssues={() => setSyncIssuesOpen(true)}
                  syncBusy={backendSyncBusy}
                  mobile
                  onSignIn={signInToBackend}
                  onAccountDashboard={() => void openAccountDashboard()}
                  onSignOut={() => void signOutOfBackend()}
                  onUpdateSettings={(settings) => void updateBackendSettings(settings)}
                  onPrivateSessionChange={setPrivateSessionActive}
                  onSyncNow={() => void syncBackendNow()}
                />
              </div>
            </header>
          )}
        <header className="topbar">
          <div className="history-nav">
            <div className="app-menu-anchor">
              <button
                className="icon-button menu-trigger"
                aria-label="Application menu"
                aria-expanded={appMenu}
                onClick={() => {
                  setAppMenu(!appMenu);
                  setMenu(null);
                }}
              >
                <MoreHorizontal size={22} />
              </button>
              {appMenu && (
                <div className="action-menu app-menu">
                  <button
                    onClick={() => {
                      chooseLibrarySource();
                      setAppMenu(false);
                    }}
                  >
                    <Plus size={15} />
                    Add music folder
                  </button>
                  <button
                    onClick={() => {
                      void refresh();
                      setAppMenu(false);
                    }}
                  >
                    <RefreshCw size={15} />
                    Refresh library
                  </button>
                  <button onClick={() => newPlaylist()}>
                    <ListMusic size={15} />
                    New playlist
                  </button>
                  <div className="menu-separator" />
                  <button onClick={() => navigate({ section: "Settings" })}>
                    <Settings2 size={15} />
                    Settings
                  </button>
                  <button
                    onClick={() => {
                      setAboutOpen(true);
                      setAppMenu(false);
                    }}
                  >
                    <AudioLines size={15} />
                    About MichoPlay
                  </button>
                </div>
              )}
            </div>
            <button
              className="icon-button"
              aria-label="Go back"
              disabled={!sharedPreview && history.index === 0 && !(page.section === "Discover" && discoverNavigation.canGoBack)}
              onClick={() => {
                if (sharedPreview) { closeSharedPreview(); return; }
                if (page.section === "Discover" && discoverBackRef.current?.()) return;
                travel(-1);
              }}
            >
              <ChevronLeft size={24} />
            </button>
            <button
              className="icon-button"
              aria-label="Go forward"
              disabled={history.index === history.entries.length - 1 && !(page.section === "Discover" && discoverNavigation.canGoForward)}
              onClick={() => {
                if (page.section === "Discover" && discoverForwardRef.current?.()) return;
                travel(1);
              }}
            >
              <ChevronRight size={24} />
            </button>
          </div>
          <DesktopGlobalSearch
            value={search}
            open={searchOpen}
            content={globalSearchContent}
            onChange={setSearch}
            onOpenChange={setSearchOpen}
            onBrowse={openDiscoverBrowse}
          />
          <button
            className={`topbar-downloads ${showPanel && panelView === "downloads" ? "active" : ""}`}
            aria-label="Downloads"
            title="Downloads"
            onClick={() => {
              setPanelView("downloads");
              setShowPanel(true);
            }}
          >
            <Download size={18} />
          </button>
          <button
            className={`topbar-settings ${page.section === "Settings" ? "active" : ""}`}
            aria-label="Settings"
            title="Settings"
            onClick={() => navigate({ section: "Settings" })}
          >
            <Settings2 size={18} />
          </button>
          <ProfileMenu
            onSettings={() => navigate({ section: "Settings" })}
            onRecents={() => navigate({ section: "Home" })}
            supportUrl={michoplayGithubUrl}
            user={backendUser}
            settings={backendSettings}
            authBusy={backendAuthBusy}
            dashboardBusy={dashboardOpening !== null}
            authError={backendAuthError}
            lastSyncedAt={backendLastSyncedAt}
            syncError={backendSyncError}
            syncIssueCount={backendUser ? libraryOutbox.rejected(backendUser.id).length : 0}
            onReviewSyncIssues={() => setSyncIssuesOpen(true)}
            syncBusy={backendSyncBusy}
            onSignIn={signInToBackend}
            onAccountDashboard={() => void openAccountDashboard()}
            onSignOut={() => void signOutOfBackend()}
            onUpdateSettings={(settings) => void updateBackendSettings(settings)}
            onPrivateSessionChange={setPrivateSessionActive}
            onSyncNow={() => void syncBackendNow()}
          />
        </header>
        <div
          className={`work-area ${showPanel ? "with-panel" : "without-panel"}`}
        >
          <section
            ref={contentScrollRef}
            className={`content-scroll ${desktopLyricsOpen ? "lyrics-open" : ""}`}
            aria-label={isAndroid && mobileTab === "downloads" ? "Downloads" : heading}
          >
            {!isAndroid && lyricsMounted && footerTrack && (
              <div
                className={`desktop-lyrics-stage ${lyricsOpen ? "" : "is-hidden"}`}
                aria-hidden={!lyricsOpen}
              >
                <LyricsView
                  track={footerTrack}
                  text={lyricsText ?? ""}
                  positionMs={player.positionMs}
                  isPlaying={player.isPlaying}
                  offsetMs={lyricsOffsetMs}
                  source={lyricsSource}
                  loading={lyricsLoading}
                  audioAmplitude={audioAmplitude}
                  visible={lyricsOpen}
                  onImported={(result) =>
                    handleLyricsImported(footerTrack.id, result)
                  }
                  onOffsetSaved={setLyricsOffsetMs}
                  onSeek={(positionMs) => void run(() => api.seek(positionMs))}
                />
              </div>
            )}
            <div
              className={`content-page-stage ${desktopLyricsOpen ? "is-hidden" : ""}`}
              aria-hidden={desktopLyricsOpen}
            >
              <>
                {startupLoading && tracks.length === 0 && (
                  <div className="startup-library-status" role="status" aria-live="polite">
                    <span className="loading-indicator" aria-hidden="true" />
                    <span>{scanPhase ?? startupPhase}</span>
                  </div>
                )}
                {sharedPreview ? (
                  <SharedLinkPreview
                    state={sharedPreview}
                    tracks={tracks}
                    downloads={youtubeDownloads}
                    busy={sharedDownloadBusy}
                    currentTrackId={player.currentTrackId}
                    isPlaying={player.isPlaying}
                    isAndroid={isAndroid}
                    favorites={favoriteSet}
                    onBack={closeSharedPreview}
                    onPlay={(track) => playCollection(track, [track])}
                    onPlaySongs={(items) => { if (items[0]) playCollection(items[0], items); }}
                    onFavorite={toggleFavorite}
                    onMenu={openTrackMenu}
                    onDownload={(item) => void downloadSharedSong(item)}
                    onDownloadMissing={(title, items) => void downloadSharedPlaylist(title, items)}
                  />
                ) : page.section === "Replay" ? (
                  <ReplayScreen
                    tracks={availableTracks}
                    currentTrackId={player.currentTrackId}
                    onPlay={(id) => {
                      const track = trackMap.get(id);
                      if (track && !hiddenTrackSet.has(id)) playCollection(track, availableTracks);
                      else setMessage("This song is no longer available in your library.");
                    }}
                    onPlayTop={(ids) => {
                      const playable = ids.filter((id) => trackMap.has(id) && !hiddenTrackSet.has(id));
                      if (playable.length) void run(() => startSource(playable, playable[0], sourceId("replay")));
                      else setMessage("These songs are no longer available in your library.");
                    }}
                    onSongs={() => navigate({ section: "Songs" })}
                  />
                ) : isAndroid && page.section === "Settings" ? (
                  mobileAboutOpen ? (
                    <MobileAboutPage
                      version={appVersion}
                      onBack={() => setMobileAboutOpen(false)}
                      onOpenUrl={(url) => {
                        void openUrl(url).catch((error) =>
                          setMessage(
                            `Could not open the link: ${String(error)}`,
                          ),
                        );
                      }}
                      onShare={() => {
                        void shareMichoPlay();
                      }}
                    />
                  ) : (
                    <MobileSettingsPage
                      roots={roots}
                      player={player}
                      equalizerBands={equalizerBands}
                      equalizerEnabled={equalizerEnabled}
                      compact={compact}
                      keepScreenAwake={keepScreenAwake}
                      scanning={scanning}
                      zoomLevel={zoomLevel}
                      downloadConcurrency={downloadConcurrency}
                      hiddenTracks={hiddenTracks}
                      onRestoreTrack={restoreTrack}
                      onBack={() => {
                          if (history.index > 0) travel(-1);
                        else navigate({ section: "Home" });
                      }}
                      onKeepScreenAwake={setKeepScreenAwake}
                      onEqualizer={(onEqualizer) => {
                        setEqualizerBands(onEqualizer);
                        saveStoredData(
                          "equalizer-bands",
                          JSON.stringify(onEqualizer),
                        );
                        return api
                          .equalizer(onEqualizer, equalizerEnabled)
                          .catch((error) => setMessage(String(error)));
                      }}
                      onEqualizerPreview={(bands) =>
                        api
                          .equalizer(bands, equalizerEnabled)
                          .catch((error) => setMessage(String(error)))
                      }
                      onEqualizerToggle={(enabled) => {
                        setEqualizerEnabled(enabled);
                        saveStoredData(
                          "equalizer-enabled",
                          JSON.stringify(enabled),
                        );
                        void run(() => api.equalizer(equalizerBands, enabled));
                      }}
                      onCompact={setCompact}
                      onAdd={chooseLibrarySource}
                      onRemove={confirmRemoveFolder}
                      onRefresh={() => void refresh()}
                      onVolume={(volume) => {
                        saveStoredData("volume", JSON.stringify(volume));
                        void run(() => api.volume(volume));
                      }}
                      onSleepTimer={(minutes, atTrackEnd) =>
                        void run(() => api.sleepTimer(minutes, atTrackEnd))
                      }
                      onZoom={setZoomLevel}
                      onDownloadConcurrency={setDownloadConcurrency}
                      onAbout={() => setMobileAboutOpen(true)}
                    />
                  )
                ) : isAndroid && mobileTab === "downloads" ? (
                  <MobileDownloadsScreen
                    downloads={youtubeDownloads}
                    clearable={clearableYoutubeDownloads}
                    onClear={() => void clearYoutubeDownloads()}
                    onControl={(id, action) =>
                      void controlYoutubeDownload(id, action)
                    }
                    onPlay={(item) => void playYoutubeDownload(item)}
                    onMenu={(item, event) =>
                      openDownloadedTrackMenu(item, event)
                    }
                    onOpenYoutube={openYoutubePage}
                  />
                ) : isAndroid && mobileTab === "search" ? (
                  <MobileSearchScreen
                    search={search}
                    onSearch={setSearch}
                    youtubeEnabled={globalYoutubeSearchEnabled}
                    youtubeSearching={globalYoutubeSearching}
                    youtubeResults={globalYoutubeResults}
                    youtubeLimit={globalYoutubeVisibleLimit}
                    youtubeHasMore={globalYoutubeHasMore}
                    youtubeLoadingMore={globalYoutubeLoadingMore}
                    youtubeError={globalYoutubeError}
                    onDiscover={openDiscoverSearch}
                    onBrowseArtists={openDiscoverBrowse}
                    onDiscoveryOpen={openDiscoveryTrack}
                    libraryTracks={tracks}
                    onPlayLibraryTrack={(track) => playCollection(track, tracks, sourceId("discover"))}
                    onYoutubeDownload={(result, query, source) =>
                      requestYoutubeDownload(result, query, source)
                    }
                    onLoadMoreYoutube={() =>
                      void globalYoutubeSearch.loadMore()
                    }
                    searchResults={searchResults}
                    recentSearchResults={recentSearchResults}
                    onChooseResult={chooseSearchResult}
                    onResultMenu={openSearchResultMenu}
                    onLoadRecentSearch={(query) => setSearch(query)}
                    onClearRecentSearches={() => {
                      setRecentSearches([]);
                      saveStoredData("recent-searches", "[]");
                    }}
                    currentTrackId={playbackSource === sourceId("search") ? player.currentTrackId : null}
                    isPlaying={playbackSource === sourceId("search") && player.isPlaying}
                    listeningArtists={listeningArtists}
                    artistSeeds={recommendationArtistSeeds}
                  />
                ) : isAndroid && mobileTab === "library" ? (
                  <MobileLibraryScreen
                    collectionUsage={collectionUsage}
                    favorites={favorites}
                    availableTracks={availableTracks}
                    playlists={playlists}
                    youtubePlaylist={youtubePlaylist}
                    trackMap={trackMap}
                    hiddenTrackSet={hiddenTrackSet}
                    onOpenFavorites={() => {
                      navigate({ section: "Favorites" });
                    }}
                    onOpenSongs={() => {
                      navigate({ section: "Songs" });
                    }}
                    onOpenPlaylist={(item) => {
                      openDetail("Playlists", "playlist", item);
                    }}
                  />
                ) : page.section === "Spotify" || page.section === "Discover" ? null : page.section === "Settings" ? (
                  <SettingsPage
                    roots={roots}
                    player={player}
                    equalizerBands={equalizerBands}
                    equalizerEnabled={equalizerEnabled}
                    compact={compact}
                    showPanel={showPanel}
                    keepScreenAwake={keepScreenAwake}
                    onKeepScreenAwake={setKeepScreenAwake}
                    globalYoutubeSearchEnabled={globalYoutubeSearchEnabled}
                    onGlobalYoutubeSearch={(enabled) => {
                      setGlobalYoutubeSearchEnabled(enabled);
                      saveStoredData(
                        "global-youtube-search-enabled",
                        JSON.stringify(enabled),
                      );
                    }}
                    scanning={scanning}
                    mobile={isAndroid}
                    zoomLevel={zoomLevel}
                    downloadConcurrency={downloadConcurrency}
                    hiddenTracks={hiddenTracks}
                    onRestoreTrack={restoreTrack}
                    onZoom={setZoomLevel}
                    onDownloadConcurrency={setDownloadConcurrency}
                    onEqualizer={(bands) => {
                      setEqualizerBands(bands);
                      saveStoredData("equalizer-bands", JSON.stringify(bands));
                      return api
                        .equalizer(bands, equalizerEnabled)
                        .catch((error) => setMessage(String(error)));
                    }}
                    onEqualizerPreview={(bands) =>
                      api
                        .equalizer(bands, equalizerEnabled)
                        .catch((error) => setMessage(String(error)))
                    }
                    onEqualizerToggle={(enabled) => {
                      setEqualizerEnabled(enabled);
                      saveStoredData(
                        "equalizer-enabled",
                        JSON.stringify(enabled),
                      );
                      void run(() => api.equalizer(equalizerBands, enabled));
                    }}
                    onCompact={setCompact}
                    onPanel={setShowPanel}
                    onAdd={chooseLibrarySource}
                    onRemove={confirmRemoveFolder}
                    onRefresh={() => void refresh()}
                    onVolume={(volume) => {
                      saveStoredData("volume", JSON.stringify(volume));
                      void run(() => api.volume(volume));
                    }}
                    onAutoplay={(enabled) => {
                      saveStoredData("autoplay", JSON.stringify(enabled));
                      void run(() => api.autoplay(enabled));
                    }}
                    onSleepTimer={(minutes, atTrackEnd) =>
                      void run(() => api.sleepTimer(minutes, atTrackEnd))
                    }
                    onDefaultPlayer={() =>
                      isAndroid
                        ? setMessage(
                            "Open an audio file from your file manager, choose MichoPlay, then tap Always to make it the default.",
                          )
                        : void run(() => api.setDefaultPlayer())
                    }
                  />
                ) : (
                  <>
                    <div
                      className={`collection-heading ${listPage ? "detail-heading" : ""}`}
                    >
                      {headingArt && listPage && (
                        <div
                          className="cover-backdrop"
                          style={{ backgroundImage: `url("${headingArt}")` }}
                        />
                      )}
                      {isAndroid && listPage && (
                        <button
                          className="mobile-detail-back"
                          aria-label="Back"
                          onClick={() => {
                            if (history.index > 0) travel(-1);
                            else navigate({ section: "Home" });
                          }}
                        >
                          <ChevronLeft size={24} />
                        </button>
                      )}
                      <div className="heading-foreground">
                        {listPage && (
                          <Cover
                            className="heading-cover"
                            keys={coverKeys(collectionTracks)}
                            icon={
                              isYoutubePlaylist ? (
                                <Youtube size={36} />
                              ) : page.detail?.kind === "folder" ? (
                                <FolderOpen size={40} />
                              ) : page.section === "Favorites" ? (
                                <Heart size={36} fill="currentColor" />
                              ) : (
                                <Music2 size={36} />
                              )
                            }
                          />
                        )}
                        <div className="heading-copy">
                          <h1>{heading}</h1>
                          <p>
                            {isYoutubePlaylist
                              ? "Download audio from YouTube by searching or pasting a link."
                              : listPage
                                ? `${collectionSongCount} ${collectionSongCount === 1 ? "Song" : "Songs"}${cloudOnlySongs.length ? " · includes cloud songs" : ` · ${headingTime(collectionDurationMs)}`}`
                                : page.section === "Home"
                                  ? `${folders.length} music folders`
                                  : page.section === "Albums"
                                    ? `${albums.length} albums`
                                    : page.section === "Artists"
                                      ? `${artists.length} artists`
                                      : page.section === "Folders"
                                        ? `${folders.length} folders`
                                        : `${playlists.length} playlists`}
                          </p>
                          {page.detail?.kind === "playlist" &&
                            !isYoutubePlaylist &&
                            !isAndroid && (
                              <div className="playlist-heading-search">
                                <label className="search-box playlist-search-control">
                                  <Search size={16} />
                                  <input
                                    aria-label={`Search ${heading}`}
                                    placeholder={`Search ${heading}`}
                                    value={inlineSearch}
                                    onFocus={() => setPlaylistSearchOpen(true)}
                                    onChange={(event) => {
                                      setInlineSearch(event.target.value);
                                      setPlaylistSearchOpen(true);
                                    }}
                                  />
                                  {inlineSearch && (
                                    <button
                                      aria-label="Clear playlist search"
                                      onClick={() => {
                                        setInlineSearch("");
                                        setPlaylistSearchOpen(false);
                                      }}
                                    >
                                      <X size={13} />
                                    </button>
                                  )}
                                </label>
                                {playlistSearchOpen && inlineSearchTerm && (
                                  <div
                                    className="playlist-heading-search-menu"
                                    role="listbox"
                                    aria-label={`Songs matching ${inlineSearch}`}
                                  >
                                    {playlistSearchMatches.map((track) => (
                                      <button
                                        key={track.id}
                                        role="option"
                                        onMouseDown={(event) =>
                                          event.preventDefault()
                                        }
                                        onClick={() => {
                                          void playCollection(
                                            track,
                                            collectionTracks,
                                          );
                                          setPlaylistSearchOpen(false);
                                        }}
                                      >
                                        <Cover keys={[track.artworkKey]} />
                                        <span>
                                          <strong>{track.title}</strong>
                                          <small>
                                            {track.hasLyrics && <LyricsBadge />}
                                            {track.artist}
                                          </small>
                                        </span>
                                      </button>
                                    ))}
                                    {!playlistSearchMatches.length && (
                                      <p>No songs found.</p>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                        </div>
                        {!isAndroid &&
                          page.section === "Home" &&
                          !page.detail && (
                            <button
                              className="home-shelf-action home-heading-add"
                              disabled={scanning}
                              onClick={chooseLibrarySource}
                            >
                              <Plus size={14} />
                              Add root folder
                            </button>
                          )}
                      </div>
                    </div>
                    {listPage ? (
                      <>
                        {isYoutubePlaylist && (
                          <section
                            className="youtube-downloader"
                            aria-label="Search YouTube audio"
                          >
                            <div className="youtube-search-header">
                              <form
                                className="youtube-search-form"
                                onSubmit={(event) => event.preventDefault()}
                              >
                                {isAndroid ? (
                                  <label className="search-box youtube-global-search">
                                    <Search size={17} />
                                    <input
                                      type="text"
                                      aria-label="Search YouTube"
                                      placeholder="Song, artist, or paste a link"
                                      value={youtubeQuery}
                                      onChange={(event) =>
                                        setYoutubeQuery(event.target.value)
                                      }
                                    />
                                    {youtubeQuery && (
                                      <button
                                        type="button"
                                        aria-label="Clear YouTube search"
                                        onClick={() => setYoutubeQuery("")}
                                      >
                                        <X size={15} />
                                      </button>
                                    )}
                                  </label>
                                ) : (
                                  <BufferedYoutubeSearch
                                    value={youtubeQuery}
                                    onChange={setYoutubeQuery}
                                  />
                                )}
                              </form>
                            </div>
                            {youtubeSearching ? (
                              <div
                                className="youtube-search-grid is-loading"
                                aria-label="Loading YouTube results"
                              >
                                {Array.from({ length: 8 }, (_, index) => (
                                  <div
                                    className="youtube-result-skeleton"
                                    key={index}
                                  >
                                    <span />
                                    <div>
                                      <i />
                                      <i />
                                    </div>
                                  </div>
                                ))}
                              </div>
                            ) : youtubeSearchError ? (
                              <p className="youtube-search-empty" role="alert">
                                {youtubeSearchError}
                              </p>
                            ) : youtubeQuery.trim() && youtubeResults.length ? (
                              <>
                                <div
                                  className="youtube-results-scroll"
                                  role="region"
                                  aria-label="YouTube search results"
                                >
                                  <div className="youtube-search-grid">
                                    {youtubeResults
                                      .slice(0, youtubeVisibleLimit)
                                      .map((result) => (
                                        <article
                                          className="youtube-result-card"
                                          key={result.id}
                                        >
                                          <div className="youtube-result-preview">
                                            <span className="youtube-result-art">
                                              {result.thumbnail ? (
                                                <img
                                                  src={result.thumbnail}
                                                  alt=""
                                                  loading="lazy"
                                                  onError={(event) => {
                                                    event.currentTarget.hidden = true;
                                                  }}
                                                />
                                              ) : (
                                                <Youtube size={24} />
                                              )}
                                              <span className="youtube-result-duration">
                                                {result.durationSeconds === null
                                                  ? result.isPlaylist
                                                    ? "Playlist"
                                                    : "YouTube"
                                                  : durationLabel(
                                                      result.durationSeconds,
                                                    )}
                                              </span>
                                            </span>
                                            <span className="youtube-result-copy">
                                              <strong>{result.title}</strong>
                                              <small>
                                                {result.hasLyrics && (
                                                  <LyricsBadge />
                                                )}
                                                {result.isPlaylist
                                                  ? "Playlist · MP3 audio"
                                                  : `Video · ${youtubeResultSize(result)}`}
                                              </small>
                                            </span>
                                          </div>
                                          <button
                                            className="youtube-result-download"
                                            aria-label={`Download ${result.title}`}
                                            onClick={(event) =>
                                              requestYoutubeDownload(
                                                result,
                                                undefined,
                                                event.currentTarget.getBoundingClientRect(),
                                              )
                                            }
                                            disabled={
                                              globalYoutubeDownloadRequested.includes(
                                                result.url,
                                              ) ||
                                              youtubeDownloads.some(
                                                (download) =>
                                                  download.url === result.url &&
                                                  ![
                                                    "failed",
                                                    "cancelled",
                                                  ].includes(download.status),
                                              )
                                            }
                                          >
                                            <Download size={14} />
                                            <span>
                                              {globalYoutubeDownloadRequested.includes(
                                                result.url,
                                              ) ||
                                              youtubeDownloads.some(
                                                (download) =>
                                                  download.url === result.url &&
                                                  ![
                                                    "failed",
                                                    "cancelled",
                                                  ].includes(download.status),
                                              )
                                                ? "Queued"
                                                : "Download"}
                                            </span>
                                          </button>
                                        </article>
                                      ))}
                                  </div>
                                </div>
                                {youtubeHasMore && (
                                  <button
                                    className="youtube-load-more"
                                    disabled={youtubeLoadingMore}
                                    onClick={() =>
                                      void folderYoutubeSearch.loadMore()
                                    }
                                  >
                                    {youtubeLoadingMore
                                      ? "Loading YouTube results…"
                                      : "Load more"}
                                  </button>
                                )}
                              </>
                            ) : youtubeQuery.trim() ? (
                              <p className="youtube-search-empty">
                                No videos found. Try a different title or link.
                              </p>
                            ) : null}
                          </section>
                        )}
                        <div
                          className={`collection-tools ${playlistSearchOpen ? "mobile-collection-search-open" : ""}`}
                        >
                          <div className="play-actions">
                            <button
                              className={`primary-play ${collectionHasCurrent ? "is-playing" : ""}`}
                              aria-label={
                                collectionHasCurrent && player.isPlaying
                                  ? `Pause ${heading}`
                                  : `Play ${heading}`
                              }
                              disabled={!visibleTracks.length}
                              onClick={() => {
                                if (collectionHasCurrent) void run(api.toggle);
                                else {
                                  const start = collectionStartTrack(sortedVisibleTracks, currentPageSource);
                                  if (start) playCollection(start);
                                }
                              }}
                            >
                              {collectionHasCurrent && player.isPlaying ? (
                                <Pause size={20} fill="currentColor" />
                              ) : (
                                <Play size={20} fill="currentColor" />
                              )}
                            </button>
                            <button
                              className={`round-button shuffle-control ${collectionShuffleActive ? "active" : ""}`}
                              aria-label="Shuffle"
                              aria-pressed={collectionShuffleActive}
                              disabled={!visibleTracks.length}
                              onClick={shuffleCollection}
                            >
                              <Shuffle size={18} />
                            </button>
                            {selectedPlaylist && selectedPlaylist.name.trim().toLocaleLowerCase() !== "youtube" && (
                              <button
                                className="round-button playlist-download-control"
                                aria-label={`Download cloud songs from ${selectedPlaylist.name}`}
                                title="Download cloud songs"
                                disabled={!(cloudPlaylistExtraCounts.get(selectedPlaylist.id) ?? 0) || Boolean(playlistDownloadBusy) || sharedDownloadBusy}
                                onClick={() => void downloadPlaylist(selectedPlaylist)}
                              >
                                {playlistDownloadBusy === selectedPlaylist.id ? <LoaderCircle className="shared-page-spinner" size={19} /> : <Download size={19} />}
                              </button>
                            )}
                            {listPage && !isYoutubePlaylist && (
                              <button
                                className="icon-button playlist-search-toggle"
                                aria-label={
                                  playlistSearchOpen
                                    ? "Hide playlist search"
                                    : "Search playlist"
                                }
                                aria-expanded={playlistSearchOpen}
                                onClick={() =>
                                  setPlaylistSearchOpen((open) => !open)
                                }
                              >
                                <Search size={18} />
                              </button>
                            )}
                          </div>
                          <div className="collection-tools-right">
                            <label className="collection-search">
                              <Search size={15} />
                              <input
                                aria-label={`Search in ${heading}`}
                                placeholder={`Search in ${heading}`}
                                value={inlineSearch}
                                onChange={(event) =>
                                  setInlineSearch(event.target.value)
                                }
                              />
                              {inlineSearch && (
                                <button
                                  className="icon-button"
                                  aria-label="Clear collection search"
                                  onClick={() => setInlineSearch("")}
                                >
                                  <X size={14} />
                                </button>
                              )}
                            </label>
                            <div className="sort-control">
                              <button
                                className={`sort-trigger ${sortMenuOpen ? "open" : ""}`}
                                aria-label={`Sort by ${trackSortOptions.find((option) => option.key === sortBy)?.label}`}
                                aria-expanded={sortMenuOpen}
                                onClick={() => setSortMenuOpen((open) => !open)}
                              >
                                <span>
                                  {
                                    trackSortOptions.find(
                                      (option) => option.key === sortBy,
                                    )?.label
                                  }
                                </span>
                                <ListFilter size={15} />
                              </button>
                              {sortMenuOpen && (
                                <div className="sort-menu" role="menu">
                                  <strong className="sort-menu-heading">
                                    Sort by
                                  </strong>
                                  {trackSortOptions.map((option) => (
                                    <button
                                      key={option.key}
                                      role="menuitemradio"
                                      aria-checked={sortBy === option.key}
                                      className={`sort-menu-option ${sortBy === option.key ? "selected" : ""}`}
                                      onClick={() => {
                                        setSortBy(option.key);
                                        saveStoredData(
                                          "collection-sort",
                                          JSON.stringify(option.key),
                                        );
                                        setSortMenuOpen(false);
                                      }}
                                    >
                                      <span>{option.label}</span>
                                      {sortBy === option.key && (
                                        <Check size={15} />
                                      )}
                                    </button>
                                  ))}
                                  <span className="sort-menu-divider" />
                                  <strong className="sort-menu-heading">
                                    View as
                                  </strong>
                                  <button
                                    role="menuitemradio"
                                    aria-checked={!compact}
                                    className={`sort-menu-option view-option ${!compact ? "selected" : ""}`}
                                    onClick={() => {
                                      setCompact(false);
                                      setSortMenuOpen(false);
                                    }}
                                  >
                                    <List size={15} />
                                    <span>List</span>
                                    {!compact && <Check size={15} />}
                                  </button>
                                  <button
                                    role="menuitemradio"
                                    aria-checked={compact}
                                    className={`sort-menu-option view-option ${compact ? "selected" : ""}`}
                                    onClick={() => {
                                      setCompact(true);
                                      setSortMenuOpen(false);
                                    }}
                                  >
                                    <AlignJustify size={15} />
                                    <span>Compact</span>
                                    {compact && <Check size={15} />}
                                  </button>
                                </div>
                              )}
                          </div>
                          {selectedPlaylist &&
                            selectedPlaylist.name.toLocaleLowerCase() !==
                              "youtube" && (
                              <div className="playlist-actions-wrap">
                                <button
                                  type="button"
                                  className="icon-button playlist-actions-trigger"
                                  aria-label="Playlist actions"
                                  aria-expanded={playlistActionsOpen}
                                  onClick={() =>
                                    setPlaylistActionsOpen((open) => !open)
                                  }
                                >
                                  <MoreVertical size={20} />
                                </button>
                                {playlistActionsOpen && (
                                  <div
                                    className="action-menu playlist-actions-menu"
                                    role="menu"
                                  >
                                    <button
                                      role="menuitem"
                                      onClick={() => {
                                        setPlaylistActionsOpen(false);
                                        setAddSongsPlaylistId(
                                          selectedPlaylist.id,
                                        );
                                        setAddSongsSelected([]);
                                        setAddSongsSearch("");
                                        setAddSongsVisibleLimit(100);
                                      }}
                                    >
                                      <Plus size={15} />
                                      Add songs
                                    </button>
                                    <button
                                      role="menuitem"
                                      onClick={() => void sharePlaylist(selectedPlaylist)}
                                    >
                                      <Share2 size={15} />
                                      Share playlist
                                    </button>
                                    <button
                                      role="menuitem"
                                      disabled={Boolean(playlistDownloadBusy) || sharedDownloadBusy || !(cloudPlaylistExtraCounts.get(selectedPlaylist.id) ?? 0)}
                                      onClick={() => void downloadPlaylist(selectedPlaylist)}
                                    >
                                      <Download size={15} />
                                      {playlistDownloadBusy === selectedPlaylist.id ? "Finding cloud downloads…" : "Download cloud songs"}
                                    </button>
                                    <button
                                      role="menuitem"
                                      onClick={() => {
                                        setPlaylistActionsOpen(false);
                                        newPlaylist(
                                          undefined,
                                          selectedPlaylist,
                                        );
                                      }}
                                    >
                                      <Pencil size={15} />
                                      Rename playlist
                                    </button>
                                    <div className="menu-separator" />
                                    <button
                                      role="menuitem"
                                      onClick={() => {
                                        setPlaylistActionsOpen(false);
                                        confirmDeletePlaylist(
                                          selectedPlaylist,
                                        );
                                      }}
                                    >
                                      <Trash2 size={15} />
                                      Delete playlist
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                          {selectedFolder && (
                            <div className="folder-detail-actions-wrap">
                              <button
                                type="button"
                                className="icon-button playlist-actions-trigger folder-detail-actions-trigger"
                                aria-label="Folder actions"
                                aria-haspopup="menu"
                                aria-expanded={playlistActionsOpen}
                                onClick={() =>
                                  setPlaylistActionsOpen((open) => !open)
                                }
                              >
                                <MoreVertical size={20} />
                              </button>
                              {playlistActionsOpen && (
                                <div
                                  className="action-menu playlist-actions-menu folder-detail-actions-menu"
                                  role="menu"
                                >
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() =>
                                      newPlaylistFromFolder(selectedFolder)
                                    }
                                  >
                                    <ListMusic size={15} />
                                    Make playlist
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                          </div>
                        </div>
                        {rows(
                          sortedVisibleTracks,
                          page.section === "Favorites"
                            ? "No favorites yet"
                            : page.section === "Recently Played"
                              ? "No listening history yet"
                              : "No songs here",
                        )}
                      </>
                    ) : page.section === "Home" ? (
                      <HomeScreen
                        albums={albums}
                        artists={artists}
                        availableTracks={availableTracks}
                        folders={folders}
                        isScanning={scanning}
                        favoriteCount={favorites.length + cloudFavoriteOnlySongs.length}
                        navigate={(section) => {
                          navigate({ section });
                        }}
                        openReplayPage={() => navigate({ section: "Replay" })}
                        currentTrackId={player.currentTrackId}
                        openYoutube={openYoutubePage}
                        openSpotify={openSpotifyPage}
                        openDiscover={openDiscoverSearch}
                        openFavorites={() => navigate({ section: "Favorites" })}
                        chooseLibrarySource={chooseLibrarySource}
                        openFolder={(item) =>
                          openDetail("Home", "folder", item)
                        }
                        openAlbum={(item) =>
                          openDetail("Albums", "album", item)
                        }
                        openArtist={(item) =>
                          openDetail("Artists", "artist", item)
                        }
                      />
                    ) : page.section === "Albums" ? (
                      <CollectionGrid
                        collections={albums}
                        kind="album"
                        isCurrentCollection={(item) => isCollectionCurrent(item, "album")}
                        onOpen={(item) => openDetail("Albums", "album", item)}
                      />
                    ) : page.section === "Artists" ? (
                      <CollectionGrid
                        collections={artists}
                        kind="artist"
                        isCurrentCollection={(item) => isCollectionCurrent(item, "artist")}
                        onOpen={(item) => openDetail("Artists", "artist", item)}
                      />
                    ) : page.section === "Folders" ? (
                      <div className="home-section">
                        <div className="section-title-row folders-view-heading">
                          <h2>Folders</h2>
                          <div className="folders-view-tools">
                            <label className="collection-search folders-view-search">
                              <Search size={15} />
                              <input
                                type="search"
                                aria-label="Search folders"
                                placeholder="Search folders"
                                value={foldersSearch}
                                onChange={(event) =>
                                  setFoldersSearch(event.target.value)
                                }
                              />
                              {foldersSearch && (
                                <button
                                  className="icon-button"
                                  aria-label="Clear folder search"
                                  onClick={() => setFoldersSearch("")}
                                >
                                  <X size={14} />
                                </button>
                              )}
                            </label>
                            <button
                              className="outline-button"
                              disabled={scanning}
                              onClick={chooseLibrarySource}
                            >
                              <Plus size={15} />
                              Add folder
                            </button>
                          </div>
                        </div>
                        <CollectionGrid
                          collections={visibleFolders}
                          kind="folder"
                          onOpen={(item) => openDetail("Home", "folder", item)}
                          onPlay={(item) => playCardCollection(item, "folder")}
                          isCurrentCollection={(item) => isCollectionCurrent(item, "folder")}
                          isPlaying={player.isPlaying}
                        />
                        {!folders.length && (
                          <Empty
                            title={
                              scanning ? "Scanning music…" : "No folders yet"
                            }
                            description="Add a music folder to browse its songs."
                          />
                        )}
                        {folders.length > 0 && !visibleFolders.length && (
                          <Empty
                            title="No matching folders"
                            description="Try another folder name."
                          />
                        )}
                      </div>
                    ) : (
                      <div className="home-section">
                        <div className="section-title-row">
                          <h2>Your playlists</h2>
                          <button
                            className="outline-button"
                            onClick={() => newPlaylist()}
                          >
                            <Plus size={15} />
                            Create playlist
                          </button>
                        </div>
                        <CollectionGrid
                          collections={[...playlists].sort((a, b) =>
                            compareCollectionUsage(collectionUsage, sourceId("playlist", a.id), sourceId("playlist", b.id)),
                          ).map((item) => ({
                            key: item.id,
                            title: item.name,
                            subtitle: "",
                            tracks: item.trackIds.flatMap((id) =>
                              !hiddenTrackSet.has(id) && trackMap.get(id)
                                ? [trackMap.get(id)!]
                                : [],
                            ),
                          }))}
                          kind="playlist"
                          onOpen={(item) =>
                            openDetail("Playlists", "playlist", item)
                          }
                          onPlay={(item) => playCardCollection(item, "playlist")}
                          isCurrentCollection={(item) => isCollectionCurrent(item, "playlist")}
                          isPlaying={player.isPlaying}
                        />
                        {!playlists.length && (
                          <Empty
                            title="No playlists yet"
                            description="Create a playlist and add songs from their action menu."
                          />
                        )}
                      </div>
                    )}
                  </>
                )}
                <div className="discover-page-host" hidden={page.section !== "Discover" || (isAndroid && mobileTab !== "home")}>
                  {visitedCatalogue.discover && <Suspense fallback={<div className="discover-notice" role="status">Loading Discover…</div>}><DiscoverScreen
                    active={page.section === "Discover" && (!isAndroid || mobileTab === "home")}
                    initialQuery={discoveryInitialQuery}
                    initialTrack={discoveryInitialTrack}
                    initialLocalTrack={discoveryInitialLocalTrack}
                    listeningArtists={listeningArtists}
                    artistSeeds={recommendationArtistSeeds}
                    seedArtistOverride={discoverySeedOverride}
                    browseRequest={discoveryBrowseRequest}
                    searchRequest={discoverySearchRequest}
                    backRef={discoverBackRef}
                    forwardRef={discoverForwardRef}
                    onNavigationChange={setDiscoverNavigation}
                    onPlayLibraryTrack={(track) => playCollection(track, tracks, sourceId("discover"))}
                    onFavoriteTrack={(trackId, discovery) => toggleFavorite(trackId, storeDiscoveryMetadata(trackId, discovery))}
                    onAddToPlaylist={(playlist, localTrack, discovery) => addToPlaylist(playlist, localTrack, storeDiscoveryMetadata(localTrack.id, discovery))}
                    onPlaySpotify={(url) => { void openUrl(url).catch(() => showToast("Could not open Spotify.")); }}
                    playlists={playlists}
                    favoriteTrackIds={favorites}
                    onBack={() => { if (history.index > 0) travel(-1); else navigate({ section: "Home" }); }}
                    libraryTracks={tracks}
                    downloads={youtubeDownloads}
                    onQueue={(candidate) => queueYoutubeDownload(candidate, undefined, undefined, true)}
                    onDownloadControl={(id, action) => { void controlYoutubeDownload(id, action); }}
                  /></Suspense>}
                </div>
                <div className="spotify-page-host" hidden={page.section !== "Spotify" || (isAndroid && mobileTab !== "home")}>
                  {visitedCatalogue.spotify && <Suspense fallback={<div className="discover-notice" role="status">Loading Spotify…</div>}><SpotifyImportScreen
                    mobile={isAndroid}
                    onBack={() => {
                      if (history.index > 0) travel(-1);
                      else navigate({ section: "Home" });
                    }}
                    libraryTracks={tracks}
                    downloads={youtubeDownloads}
                    downloadConcurrency={downloadConcurrency}
                    onQueue={(candidate, playlist) =>
                      queueYoutubeDownload(candidate, undefined, playlist, true)
                    }
                    onDownloadControl={(id, action) => {
                      void controlYoutubeDownload(id, action);
                    }}
                  /></Suspense>}
                </div>
              </>
            </div>
          </section>
          {showPanel && (
            <>
              <div
                className="resize-handle panel-resize"
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize side panel"
                onPointerDown={(event) => startResize("panel", event)}
              />
              <aside
                className="now-panel"
                aria-label={
                  panelView === "downloads"
                    ? "Downloads"
                    : "Now playing and queue"
                }
              >
                <div className="now-panel-head">
                  <button
                    className="icon-button now-panel-close"
                    aria-label="Hide side panel"
                    title="Hide side panel"
                    onClick={() => setShowPanel(false)}
                  >
                    <PanelRightClose size={16} />
                  </button>
                  <div
                    className="side-panel-tabs"
                    role="tablist"
                    aria-label="Side panel"
                  >
                    <button
                      role="tab"
                      aria-selected={panelView === "now-playing"}
                      className={panelView === "now-playing" ? "selected" : ""}
                      onClick={() => setPanelView("now-playing")}
                    >
                      Now playing
                    </button>
                    <button
                      role="tab"
                      aria-selected={panelView === "downloads"}
                      className={panelView === "downloads" ? "selected" : ""}
                      onClick={() => setPanelView("downloads")}
                    >
                      Downloads
                      {youtubeDownloads.some(
                        (item) =>
                          item.status === "downloading" ||
                          item.status === "queued",
                      ) && (
                        <span className="download-tab-count">
                          {
                            youtubeDownloads.filter(
                              (item) =>
                                item.status === "downloading" ||
                                item.status === "queued",
                            ).length
                          }
                        </span>
                      )}
                    </button>
                  </div>
                  <div className="now-panel-tools">
                    {panelView === "now-playing" ? (
                      <button
                        className="icon-button"
                        aria-label="More options for current song"
                        title="More options"
                        disabled={!nowPlayingTrack}
                        onClick={(event) => {
                          if (nowPlayingTrack)
                            openTrackMenu(nowPlayingTrack, event);
                        }}
                      >
                        <MoreHorizontal size={18} />
                      </button>
                    ) : null}
                  </div>
                </div>
                {panelView === "downloads" ? (
                  <div className="download-manager" aria-live="polite">
                    <div className="download-manager-heading">
                      <strong>Your downloads</strong>
                      <span>
                        {
                          youtubeDownloads.filter(
                            (item) =>
                              item.status === "downloading" ||
                              item.status === "queued",
                          ).length
                        }{" "}
                        active
                      </span>
                      {clearableYoutubeDownloads && (
                        <button
                          className="download-clear-button"
                          onClick={() => void clearYoutubeDownloads()}
                        >
                          <Trash2 size={13} />
                          Clear
                        </button>
                      )}
                    </div>
                    {youtubeDownloads.length ? (
                      <>
                        <DownloadProgressList
                          downloads={youtubeDownloads}
                          onControl={(id, action) =>
                            void controlYoutubeDownload(id, action)
                          }
                          onPlay={(item) => void playYoutubeDownload(item)}
                          onMenu={(item, event) =>
                            openDownloadedTrackMenu(item, event)
                          }
                          renderSong={(item) => (
                            <DownloadCard item={item}
                              onControl={(id, action) => void controlYoutubeDownload(id, action)}
                              onPlay={(download) => void playYoutubeDownload(download)}
                              onMenu={openDownloadedTrackMenu}
                            />
                          )}
                        />
                      </>
                    ) : (
                      <div className="download-manager-empty">
                        <strong>No downloads yet</strong>
                        <span>Find a song in Search to add it here.</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    {nowPlayingTrack ? (
                      <div
                        className={`now-track ${nowPlayingIsActive ? "is-active" : ""}`}
                      >
                        <Cover
                          className="now-cover"
                          keys={[nowPlayingTrack.artworkKey]}
                        />
                        <div className="now-title">
                          <div className="now-track-copy">
                            <strong>{nowPlayingTrack.title}</strong>
                            <span>
                              {nowPlayingTrack.hasLyrics && <LyricsBadge />}
                              {nowPlayingTrack.artist}
                            </span>
                          </div>
                          <button
                            className={`row-action visible ${favorites.includes(nowPlayingTrack.id) ? "selected" : ""}`}
                            aria-label="Toggle favorite"
                            onClick={() => toggleFavorite(nowPlayingTrack.id)}
                          >
                            <Heart
                              size={17}
                              fill={
                                favorites.includes(nowPlayingTrack.id)
                                  ? "currentColor"
                                  : "none"
                              }
                            />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="now-empty">
                        <span className="now-empty-icon">
                          <AudioLines size={23} />
                        </span>
                        <div className="now-empty-copy">
                          <strong>Ready when you are</strong>
                          <span>
                            Pick a song from your library to start listening.
                          </span>
                        </div>
                        <button
                          className="now-empty-action"
                          onClick={() => navigate({ section: "Songs" })}
                        >
                          <Music2 size={14} />
                          Browse songs
                          <ArrowRight size={14} />
                        </button>
                      </div>
                    )}
                    <div className="queue-hint">
                      <ListMusic size={16} />
                      <span>Up next</span>
                      <span className="queue-empty">
                        {player.queue.length} songs
                      </span>
                    </div>
                    <div className="queue-list">
                      {visibleQueue.map((id, index) => {
                        const track = trackMap.get(id);
                        return track ? (
                          <div
                            key={id}
                            draggable
                            data-queue-motion={id}
                            data-queue-surface="desktop"
                            className={`queue-row ${draggedQueue === index ? "dragging" : ""} ${queueDrop === index ? "drop-target" : ""} ${player.priorityQueue.includes(id) ? "priority" : ""}`}
                            onDragStart={(event) => {
                              setDraggedQueue(index);
                              event.dataTransfer.setData(
                                "application/michoplay-queue",
                                String(index),
                              );
                              event.dataTransfer.effectAllowed = "move";
                            }}
                            onDragOver={(event) => {
                              if (draggedQueue !== null) {
                                event.preventDefault();
                                setQueueDrop(index);
                              }
                            }}
                            onDrop={(event) => {
                              event.preventDefault();
                              if (
                                draggedQueue !== null &&
                                draggedQueue !== index
                              )
                                void runQueueMotion(() =>
                                  api.queueMove(draggedQueue, index),
                                );
                              setDraggedQueue(null);
                              setQueueDrop(null);
                            }}
                            onDragEnd={() => {
                              setDraggedQueue(null);
                              setQueueDrop(null);
                            }}
                          >
                            <GripVertical className="queue-grip" size={13} />
                            <button
                              className="queue-song"
                              onClick={() => void run(() => api.play(id))}
                            >
                              <Cover
                                className="queue-cover"
                                keys={[track.artworkKey]}
                              />
                              <span className="queue-song-copy">
                                <span className="queue-label queue-label-title">
                                  {track.title}
                                </span>
                                <span className="queue-label queue-label-artist">
                                  {track.hasLyrics && <LyricsBadge />}
                                  {track.artist}
                                </span>
                              </span>
                            </button>
                            <div className="queue-actions">
                              <button
                                className="icon-button"
                                aria-label={`Move ${track.title} up`}
                                disabled={index === 0}
                                onClick={() =>
                                  void runQueueMotion(() =>
                                    api.queueMove(index, index - 1),
                                  )
                                }
                              >
                                <ChevronUp size={13} />
                              </button>
                              <button
                                className="icon-button"
                                aria-label={`Move ${track.title} down`}
                                disabled={index === player.queue.length - 1}
                                onClick={() =>
                                  void runQueueMotion(() =>
                                    api.queueMove(index, index + 1),
                                  )
                                }
                              >
                                <ChevronDown size={13} />
                              </button>
                              <button
                                className="icon-button"
                                aria-label={`Remove ${track.title} from queue`}
                                onClick={() =>
                                  void run(() => api.queueRemove(index))
                                }
                              >
                                <X size={13} />
                              </button>
                            </div>
                          </div>
                        ) : null;
                      })}
                    </div>
                    {!queueExpanded &&
                      player.queue.length > visibleQueue.length && (
                        <button
                          className="queue-expand-button"
                          onClick={() => setQueueExpanded(true)}
                        >
                          Show all {player.queue.length} queued songs
                        </button>
                      )}
                    {queueExpanded && player.queue.length > 80 && (
                      <button
                        className="queue-expand-button"
                        onClick={() => setQueueExpanded(false)}
                      >
                        Show fewer queued songs
                      </button>
                    )}
                    {!player.queue.length && (
                      <p className="queue-notice">
                        Add songs to the queue from their action menu.
                      </p>
                    )}
                  </>
                )}
              </aside>
            </>
          )}
        </div>
        <footer className="player-bar" aria-label="Playback controls">
          <div className="now-playing-mini">
            {footerTrack && (
              <Cover className="mini-cover" keys={[footerTrack.artworkKey]} />
            )}
            <div className="track-copy">
              <span className="track-title">
                {footerTrack?.title ?? "Nothing playing"}
              </span>
              <span className="track-artist">
                {footerTrack?.hasLyrics && <LyricsBadge />}
                {footerTrack?.artist ?? ""}
              </span>
            </div>
            {footerTrack && (
              <button
                className={`row-action visible ${favorites.includes(footerTrack.id) ? "selected" : ""}`}
                aria-label="Toggle favorite"
                onClick={() => toggleFavorite(footerTrack.id)}
              >
                <Heart
                  size={15}
                  fill={
                    favorites.includes(footerTrack.id) ? "currentColor" : "none"
                  }
                />
              </button>
            )}
          </div>
          <div className="transport">
            <TransportControls
              layout="bar"
              player={player}
              disabled={!tracks.length}
              onShuffle={() => void runQueueMotion(toggleShuffle)}
              onPrevious={() => void run(api.previous)}
              onToggle={() =>
                void run(
                  current
                    ? api.toggle
                    : footerTrack
                      ? () => api.play(footerTrack.id)
                      : api.toggle,
                )
              }
              onNext={() => void run(api.next)}
              onRepeat={() => void run(api.repeat)}
            />
            <div className="seek-row">
              <span>{time(seekPreviewMs ?? player.positionMs)}</span>
              <input
                type="range"
                min="0"
                max={Math.max(1, player.durationMs)}
                value={Math.min(
                  seekPreviewMs ?? player.positionMs,
                  player.durationMs,
                )}
                style={
                  {
                    "--range-value": `${Math.min(100, player.durationMs ? ((seekPreviewMs ?? player.positionMs) / player.durationMs) * 100 : 0)}%`,
                  } as CSSProperties
                }
                aria-label="Seek"
                disabled={!current}
                onChange={(event) => previewSeek(Number(event.target.value))}
                onPointerUp={(event) =>
                  void commitSeek(Number(event.currentTarget.value))
                }
                onKeyUp={(event) =>
                  void commitSeek(Number(event.currentTarget.value))
                }
              />
              <span>{time(player.durationMs)}</span>
            </div>
          </div>
          <div className="player-options">
            <SleepTimerControl
              player={player}
              onSet={(minutes, atTrackEnd) =>
                void run(() => api.sleepTimer(minutes, atTrackEnd))
              }
              placement="bar"
            />
            <button
              className={`icon-button lyrics-trigger ${lyricsOpen ? "active" : ""}`}
              aria-label={lyricsOpen ? "Close lyrics" : "Open lyrics"}
              aria-pressed={lyricsOpen}
              title={lyricsOpen ? "Close lyrics" : "Lyrics"}
              disabled={!footerTrack}
              onClick={() => {
                const next = !lyricsOpen;
                setLyricsOpen(next);
                if (next) {
                  setLyricsMounted(true);
                  setPanelView("now-playing");
                  setShowPanel(true);
                }
              }}
            >
              <Mic2 size={17} />
            </button>
            <button
              className="icon-button"
              aria-label={
                showPanel ? "Hide now playing panel" : "Show now playing panel"
              }
              onClick={() => setShowPanel(!showPanel)}
            >
              {showPanel ? (
                <PanelRightClose size={17} />
              ) : (
                <PanelRightOpen size={17} />
              )}
            </button>
            <VolumeControl
              volume={player.volume}
              onChange={setVolume}
              onToggleMute={toggleMute}
            />
            <button
              className={`transport-button full-mode-trigger ${fullMode ? "active" : ""}`}
              aria-label={fullMode ? "Exit full mode" : "Open full mode"}
              title={fullMode ? "Exit full mode" : "Full mode"}
              onClick={toggleFullMode}
            >
              {fullMode ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            </button>
          </div>
        </footer>
        {((scanning && !scanNotificationDismissed) || dashboardOpening || message) && (
          <div className="app-notification-stack" aria-live="polite">
            {dashboardOpening && (
              <div className="app-notification-badge account-opening" role="status">
                <span className="app-notification-spinner loading-indicator" aria-hidden="true" />
                <span className="app-notification-copy">
                  {dashboardOpening === "preparing" ? "Signing you in…" : "Opening dashboard…"}
                </span>
              </div>
            )}
            {scanning && !scanNotificationDismissed && (
              <div className="app-notification-badge scanning" role="status">
                <span className="app-notification-spinner loading-indicator" aria-hidden="true" />
                <span className="app-notification-copy">Scanning library…</span>
                <button
                  className="app-notification-action"
                  disabled={!scanPhase}
                  onClick={() => void api.cancelScan().catch(() => {})}
                >
                  Cancel
                </button>
                <button
                  className="app-notification-dismiss"
                  aria-label="Dismiss scan notification"
                  onClick={() => setScanNotificationDismissed(true)}
                >
                  <X size={15} />
                </button>
              </div>
            )}
            {message && (
              <div className="app-notification-badge" role="status">
                <span className="app-notification-copy">
                  {message.includes("Refresh the folder") ? (
                    <>
                      {message.split("Refresh the folder")[0]}
                      <button
                        className="inline-link"
                        onClick={() => void refresh()}
                      >
                        Refresh the folder
                      </button>
                      {message.split("Refresh the folder")[1]}
                    </>
                  ) : (
                    message
                  )}
                </span>
                <button
                  className="app-notification-dismiss"
                  aria-label="Dismiss notification"
                  onClick={() => setMessage("")}
                >
                  <X size={15} />
                </button>
              </div>
            )}
          </div>
        )}
        {fullMode && (
          <section className="full-player-mode" aria-label="Full mode player">
            <div className="full-mode-backdrop">
              {footerTrack && (
                <Cover
                  className="full-mode-blur"
                  keys={[footerTrack.artworkKey]}
                />
              )}
            </div>
            <header className="full-mode-top">
              <span>
                <AudioLines size={18} /> MichoPlay
              </span>
              <div className="full-mode-top-actions">
                <SleepTimerControl
                  player={player}
                  onSet={(minutes, atTrackEnd) =>
                    void run(() => api.sleepTimer(minutes, atTrackEnd))
                  }
                  placement="full-mode"
                />
                <button className="full-mode-exit" onClick={toggleFullMode}>
                  <Minimize2 size={17} />
                  Exit full mode
                </button>
                <div className="full-mode-view-picker" role="group" aria-label="Full mode view">
                  <button
                    className={!fullModeVisualizer && !fullModeLyrics ? "active" : ""}
                    aria-pressed={!fullModeVisualizer && !fullModeLyrics}
                    title="Show album art"
                    onClick={() => {
                      setFullModeVisualizer(false);
                      setFullModeLyrics(false);
                      setFullModeSplitLyrics(false);
                    }}
                  >
                    <ImageIcon size={15} />
                    <span>Album art</span>
                  </button>
                  <button
                    className={fullModeVisualizer ? "active" : ""}
                    aria-pressed={fullModeVisualizer}
                    title="Show visualizer"
                    onClick={() => {
                      setFullModeVisualizer(true);
                      setFullModeLyrics(false);
                      setFullModeSplitLyrics(false);
                    }}
                  >
                    <AudioLines size={15} />
                    <span>Visualizer</span>
                  </button>
                  <button
                    className={fullModeLyrics && !fullModeSplitLyrics ? "active" : ""}
                    aria-pressed={fullModeLyrics && !fullModeSplitLyrics}
                    title="Show lyrics"
                    onClick={() => {
                      setFullModeVisualizer(false);
                      setFullModeLyrics(true);
                      setFullModeSplitLyrics(false);
                    }}
                  >
                    <Mic2 size={15} />
                    <span>Lyrics</span>
                  </button>
                  <button
                    className={fullModeSplitLyrics ? "active" : ""}
                    aria-pressed={fullModeSplitLyrics}
                    title="Show split lyrics layout"
                    onClick={() => {
                      setFullModeVisualizer(false);
                      setFullModeLyrics(true);
                      setFullModeSplitLyrics(true);
                    }}
                  >
                    <Columns2 size={15} />
                    <span>Split</span>
                  </button>
                </div>
                <button
                  className="full-mode-queue-toggle"
                  aria-pressed={!fullModeSideCollapsed}
                  aria-label={fullModeSideCollapsed ? "Show queue sidebar" : "Hide queue sidebar"}
                  title={fullModeSideCollapsed ? "Show queue sidebar" : "Hide queue sidebar"}
                  onClick={() => setFullModeSideCollapsed((collapsed) => !collapsed)}
                >
                  {fullModeSideCollapsed ? <PanelRightOpen size={16} /> : <PanelRightClose size={16} />}
                  <span>{fullModeSideCollapsed ? "Show queue" : "Hide queue"}</span>
                </button>
              </div>
            </header>
            <div className={`full-mode-layout ${fullModeSideCollapsed ? "side-collapsed" : ""}`}>
              <div className={`full-mode-main ${fullModeSplitLyrics && fullModeLyrics ? "is-split-lyrics" : ""}`}>
                {fullModeVisualizer && footerTrack ? (
                  <div className="full-mode-visualizer-wrap">
                    <ParticleVisualizer
                      bands={player.visualizerBands}
                      playing={player.isPlaying}
                    />
                  </div>
                ) : fullModeLyrics && footerTrack ? (
                  <div className="full-mode-lyrics-wrap">
                    <LyricsView
                      track={footerTrack}
                      text={lyricsText ?? ""}
                      positionMs={player.positionMs}
                      isPlaying={player.isPlaying}
                      offsetMs={lyricsOffsetMs}
                      source={lyricsSource}
                      loading={lyricsLoading}
                      audioAmplitude={audioAmplitude}
                      modeOverride={fullModeSplitLyrics ? "scroll" : undefined}
                      onImported={(result) =>
                        handleLyricsImported(footerTrack.id, result)
                      }
                      onOffsetSaved={setLyricsOffsetMs}
                      onSeek={(positionMs) =>
                        void run(() => api.seek(positionMs))
                      }
                    />
                  </div>
                ) : (
                  <div className="full-mode-art-wrap">
                    {footerTrack ? (
                      <Cover
                        className="full-mode-art"
                        keys={[footerTrack.artworkKey]}
                      />
                    ) : (
                      <div className="full-mode-art full-mode-art-empty">
                        <Music2 size={60} />
                      </div>
                    )}
                  </div>
                )}
                {fullModeSplitLyrics && fullModeLyrics && footerTrack && (
                  <div className="full-mode-split-art">
                    <Cover
                      className="full-mode-art"
                      keys={[footerTrack.artworkKey]}
                    />
                  </div>
                )}
                <div className="full-mode-song">
                  <div>
                    <strong>{footerTrack?.title ?? "Nothing playing"}</strong>
                    <span>
                      {footerTrack?.artist ?? "Choose a song from your library"}
                    </span>
                  </div>
                  {footerTrack && (
                    <button
                      className={`full-mode-favorite ${favorites.includes(footerTrack.id) ? "active" : ""}`}
                      aria-label={
                        favorites.includes(footerTrack.id)
                          ? "Remove from favorites"
                          : "Add to favorites"
                      }
                      onClick={() => toggleFavorite(footerTrack.id)}
                    >
                      <Heart
                        size={22}
                        fill={
                          favorites.includes(footerTrack.id)
                            ? "currentColor"
                            : "none"
                        }
                      />
                    </button>
                  )}
                </div>
                <div className="full-mode-controls">
                  <TransportControls
                    layout="full"
                    player={player}
                    onShuffle={() => void runQueueMotion(toggleShuffle)}
                    onPrevious={() => void run(api.previous)}
                    onToggle={() =>
                      void run(
                        current
                          ? api.toggle
                          : footerTrack
                            ? () => api.play(footerTrack.id)
                            : api.toggle,
                      )
                    }
                    onNext={() => void run(api.next)}
                    onRepeat={() => void run(api.repeat)}
                    lyricsActive={fullModeLyrics}
                    onLyrics={() => {
                      setFullModeVisualizer(false);
                      setFullModeLyrics((open) => !open);
                      setFullModeSplitLyrics(false);
                    }}
                  />
                  <div className="full-mode-seek">
                    <span>{time(seekPreviewMs ?? player.positionMs)}</span>
                    <input
                      type="range"
                      min="0"
                      max={Math.max(1, player.durationMs)}
                      value={Math.min(
                        seekPreviewMs ?? player.positionMs,
                        player.durationMs,
                      )}
                      style={
                        {
                          "--range-value": `${Math.min(100, player.durationMs ? ((seekPreviewMs ?? player.positionMs) / player.durationMs) * 100 : 0)}%`,
                        } as CSSProperties
                      }
                      aria-label="Seek"
                      disabled={!current}
                      onChange={(event) =>
                        previewSeek(Number(event.target.value))
                      }
                      onPointerUp={(event) =>
                        void commitSeek(Number(event.currentTarget.value))
                      }
                      onKeyUp={(event) =>
                        void commitSeek(Number(event.currentTarget.value))
                      }
                    />
                    <span>{time(player.durationMs)}</span>
                  </div>
                  <div className="full-mode-volume">
                    <VolumeControl
                      volume={player.volume}
                      onChange={setVolume}
                      onToggleMute={toggleMute}
                    />
                  </div>
                </div>
              </div>
              <aside className="full-mode-side">
                <div
                  className="full-mode-tabs"
                  role="tablist"
                  aria-label="Full mode side panel"
                >
                  <button
                    role="tab"
                    aria-selected={fullPanelTab === "queue"}
                    className={fullPanelTab === "queue" ? "active" : ""}
                    onClick={() => setFullPanelTab("queue")}
                  >
                    Queue
                  </button>
                  <button
                    role="tab"
                    aria-selected={fullPanelTab === "browse"}
                    className={fullPanelTab === "browse" ? "active" : ""}
                    onClick={() => setFullPanelTab("browse")}
                  >
                    Browse
                  </button>
                </div>
                {fullPanelTab === "queue" ? (
                  <div className="full-mode-list">
                    <h2>Now playing</h2>
                    {footerTrack && (
                      <button
                        className="full-mode-track current"
                        onClick={() => {
                          if (current) void run(api.toggle);
                        }}
                      >
                        <Cover
                          className="full-mode-track-cover"
                          keys={[footerTrack.artworkKey]}
                        />
                        <span>
                          <strong>{footerTrack.title}</strong>
                          <small>{footerTrack.artist}</small>
                        </span>
                      </button>
                    )}
                    <h2>Up next</h2>
                    {visibleQueue.map((id) => {
                      const track = trackMap.get(id);
                      return track ? (
                        <button
                          className="full-mode-track"
                          key={id}
                          data-queue-motion={id}
                          data-queue-surface="full"
                          onClick={() => void run(() => api.play(id))}
                        >
                          <Cover
                            className="full-mode-track-cover"
                            keys={[track.artworkKey]}
                          />
                          <span>
                            <strong>{track.title}</strong>
                            <small>
                              {track.hasLyrics && <LyricsBadge />}
                              {track.artist}
                            </small>
                          </span>
                        </button>
                      ) : null;
                    })}
                    {!player.queue.length && (
                      <p className="full-mode-empty">Nothing queued</p>
                    )}
                  </div>
                ) : (
                  <div className="full-mode-list full-mode-browse">
                    {fullBrowsePlaylistId ? (
                      <>
                        <button
                          className="full-mode-back"
                          onClick={() => setFullBrowsePlaylistId(null)}
                        >
                          <ChevronLeft size={14} />
                          <span>{fullBrowsePlaylist?.name ?? "Playlists"}</span>
                        </button>
                        {fullBrowsePlaylistTracks
                          .slice(0, fullBrowseVisibleLimit)
                          .map((track) => (
                            <button
                              className="full-mode-track"
                              key={track.id}
                              onClick={() =>
                                void run(() =>
                                  startSource(fullBrowsePlaylistTracks.map((item) => item.id), track.id,
                                    sourceId("playlist", fullBrowsePlaylistId)),
                                )
                              }
                            >
                              <Cover
                                className="full-mode-track-cover"
                                keys={[track.artworkKey]}
                              />
                              <span>
                                <strong>{track.title}</strong>
                                <small>
                                  {track.hasLyrics && <LyricsBadge />}
                                  {track.artist}
                                </small>
                              </span>
                            </button>
                          ))}
                        {fullBrowsePlaylistTracks.length >
                          fullBrowseVisibleLimit && (
                          <button
                            className="queue-expand-button"
                            onClick={() =>
                              setFullBrowseVisibleLimit((prior) => prior + 100)
                            }
                          >
                            Show more songs (
                            {fullBrowsePlaylistTracks.length -
                              fullBrowseVisibleLimit}{" "}
                            remaining)
                          </button>
                        )}
                        {!fullBrowsePlaylistTracks.length && (
                          <p className="full-mode-empty">
                            This playlist has no songs yet.
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <div
                          className="full-mode-browse-tabs"
                          role="tablist"
                          aria-label="Browse your music"
                        >
                          <button
                            role="tab"
                            aria-selected={fullBrowseTab === "playlists"}
                            className={
                              fullBrowseTab === "playlists" ? "active" : ""
                            }
                            onClick={() => setFullBrowseTab("playlists")}
                          >
                            Playlists
                          </button>
                          <button
                            role="tab"
                            aria-selected={fullBrowseTab === "library"}
                            className={
                              fullBrowseTab === "library" ? "active" : ""
                            }
                            onClick={() => setFullBrowseTab("library")}
                          >
                            Library
                          </button>
                        </div>
                        {fullBrowseTab === "playlists" ? (
                          <>
                            <h2>Your playlists</h2>
                            {playlists.map((playlist) => {
                              const playlistTracks = playlist.trackIds.flatMap(
                                (id) =>
                                  !hiddenTrackSet.has(id) && trackMap.get(id)
                                    ? [trackMap.get(id)!]
                                    : [],
                              );
                              return (
                                <button
                                  className="full-mode-track full-mode-playlist"
                                  key={playlist.id}
                                  onClick={() =>
                                    setFullBrowsePlaylistId(playlist.id)
                                  }
                                >
                                  <Cover
                                    className="full-mode-track-cover"
                                    keys={coverKeys(playlistTracks)}
                                    icon={<ListMusic size={18} />}
                                  />
                                  <span>
                                    <strong>{playlist.name}</strong>
                                    <small>
                                      {playlistSongCount(playlist)}{" "}
                                      {playlistSongCount(playlist) === 1
                                        ? "song"
                                        : "songs"}
                                    </small>
                                  </span>
                                  <ChevronRight
                                    className="full-mode-playlist-chevron"
                                    size={15}
                                  />
                                </button>
                              );
                            })}
                            {!playlists.length && (
                              <p className="full-mode-empty">
                                Your playlists will appear here.
                              </p>
                            )}
                          </>
                        ) : (
                          <>
                            <h2>All songs</h2>
                            {availableTracks
                              .slice(0, fullBrowseVisibleLimit)
                              .map((track) => (
                                <button
                                  className="full-mode-track"
                                  key={track.id}
                                  onClick={() =>
                                    void run(() =>
                                      startSource(availableTracks.map((item) => item.id), track.id, sourceId("songs")),
                                    )
                                  }
                                >
                                  <Cover
                                    className="full-mode-track-cover"
                                    keys={[track.artworkKey]}
                                  />
                                  <span>
                                    <strong>{track.title}</strong>
                                    <small>
                                      {track.hasLyrics && <LyricsBadge />}
                                      {track.artist}
                                    </small>
                                  </span>
                                </button>
                              ))}
                            {availableTracks.length >
                              fullBrowseVisibleLimit && (
                              <button
                                className="queue-expand-button"
                                onClick={() =>
                                  setFullBrowseVisibleLimit(
                                    (prior) => prior + 100,
                                  )
                                }
                              >
                                Show more songs (
                                {availableTracks.length -
                                  fullBrowseVisibleLimit}{" "}
                                remaining)
                              </button>
                            )}
                            {!availableTracks.length && (
                              <p className="full-mode-empty">
                                Import songs to browse your library.
                              </p>
                            )}
                          </>
                        )}
                      </>
                    )}
                  </div>
                )}
              </aside>
            </div>
          </section>
        )}
      </section>
      {isAndroid && !mobilePlayerOpen && (
        <>
          {current && (
            <>
              <div className="mobile-bottom-scrim" aria-hidden="true" />
              <div
                className={`mobile-mini-player ${page.section === "Settings" ? "settings-open" : ""}`}
              >
                <button
                  className="mobile-mini-track"
                  onClick={() => setMobilePlayerOpen(true)}
                  disabled={!footerTrack}
                >
                  {footerTrack && (
                    <Cover
                      className="mobile-mini-cover"
                      keys={[footerTrack.artworkKey]}
                    />
                  )}
                  <span>
                    <strong>{footerTrack?.title ?? "Nothing playing"}</strong>
                    <small>
                      {footerTrack?.hasLyrics && <LyricsBadge />}
                      {footerTrack?.artist ?? "Choose a song to start"}
                    </small>
                  </span>
                </button>
                {footerTrack && (
                  <>
                    <button
                      className={`mobile-mini-action ${favorites.includes(footerTrack.id) ? "selected" : ""}`}
                      aria-label={
                        favorites.includes(footerTrack.id)
                          ? "Remove from liked songs"
                          : "Add to liked songs"
                      }
                      onClick={() => toggleFavorite(footerTrack.id)}
                    >
                      <Heart
                        size={19}
                        fill={
                          favorites.includes(footerTrack.id)
                            ? "currentColor"
                            : "none"
                        }
                      />
                    </button>
                    <button
                      className="mobile-mini-skip"
                      aria-label="Previous track"
                      onClick={() => void run(api.previous)}
                    >
                      <SkipBack size={17} fill="currentColor" />
                    </button>
                    <button
                      className="mobile-mini-play"
                      aria-label={player.isPlaying ? "Pause" : "Play"}
                      onClick={() =>
                        void run(
                          current ? api.toggle : () => api.play(footerTrack.id),
                        )
                      }
                    >
                      {player.isPlaying ? (
                        <Pause size={18} fill="currentColor" />
                      ) : (
                        <Play size={18} fill="currentColor" />
                      )}
                    </button>
                    <button
                      className="mobile-mini-skip"
                      aria-label="Next track"
                      onClick={() => void run(api.next)}
                    >
                      <SkipForward size={17} fill="currentColor" />
                    </button>
                  </>
                )}
                <div
                  className="mobile-mini-progress"
                  role="progressbar"
                  aria-label="Playback progress"
                  aria-valuemin={0}
                  aria-valuemax={player.durationMs || 0}
                  aria-valuenow={Math.min(player.positionMs, player.durationMs)}
                >
                  <span
                    style={{
                      width: `${Math.min(100, player.durationMs ? (player.positionMs / player.durationMs) * 100 : 0)}%`,
                    }}
                  />
                </div>
              </div>
            </>
          )}
          <MobileNav
            mobileTab={mobileTab}
            section={page.section}
            downloadCount={mobileDownloadBadgeCount}
            downloadNavRef={downloadNavRef}
            onHome={() => setMobileTab("home")}
            onLibrary={() => setMobileTab("library")}
            onYoutube={openYoutubePage}
            onDownloads={openMobileDownloads}
            onSearch={() => setMobileTab("search")}
          />
          {downloadFeedback && (
            <>
              <span
                key={`flight-${downloadFeedback.key}`}
                className="mobile-download-flight"
                aria-hidden="true"
                style={
                  {
                    left: downloadFeedback.x,
                    top: downloadFeedback.y,
                    "--flight-end-x": `${downloadFeedback.targetX}px`,
                    "--flight-end-y": `${downloadFeedback.targetY}px`,
                  } as CSSProperties
                }
              >
                <Download size={18} />
              </span>
              <div
                key={`notice-${downloadFeedback.key}`}
                className="mobile-download-confirmation"
                role="status"
              >
                <Download size={16} />
                <span>{downloadFeedback.label}</span>
              </div>
            </>
          )}
        </>
      )}
      {isAndroid && mobilePlayerOpen && (
        <section className="mobile-player-screen" aria-label="Now playing" onClickCapture={(event) => {
          if (event.target instanceof Element && event.target.closest("button")) void api.haptic("click").catch(() => undefined);
        }}>
          <header className="mobile-player-top">
            <button
              aria-label="Close player"
              onClick={() => setMobilePlayerOpen(false)}
            >
              <ChevronDown size={27} />
            </button>
            <div>
              <span className="mobile-player-brand-row">
                <img
                  className="mobile-player-app-logo"
                  src="/michoplay-logo.svg"
                  alt=""
                />
                <small>MichoPlay</small>
              </span>
            </div>
            <button
              aria-label="Track options"
              onClick={(event) =>
                footerTrack && openTrackMenu(footerTrack, event)
              }
            >
              <MoreVertical size={23} />
            </button>
          </header>
          {footerTrack ? (
            <>
              <div className="mobile-player-body">
                <div className="mobile-player-art-column">
                  <div
                    className={`mobile-player-art-swipe ${mobilePlayerLyricsOpen ? "showing-lyrics" : ""} ${mobileTrackIsDragging ? "is-dragging" : ""} ${mobileTrackSwipeOffset < 0 ? "swiping-next" : mobileTrackSwipeOffset > 0 ? "swiping-previous" : ""}`}
                    style={
                      {
                        "--mobile-art-offset": `${mobileTrackSwipeOffset}px`,
                        "--mobile-art-rotation": `${mobileTrackSwipeOffset * 0.012}deg`,
                        "--mobile-art-opacity": `${Math.max(0.68, 1 - Math.abs(mobileTrackSwipeOffset) / 1000)}`,
                      } as CSSProperties
                    }
                    onPointerDown={
                      !mobilePlayerLyricsOpen
                        ? (event) => {
                            mobileTrackSwipeStartX.current = event.clientX;
                            mobileTrackSwipeMoved.current = false;
                            setMobileTrackIsDragging(true);
                            event.currentTarget.setPointerCapture(event.pointerId);
                          }
                        : undefined
                    }
                    onPointerMove={
                      !mobilePlayerLyricsOpen
                        ? (event) => {
                            if (mobileTrackSwipeStartX.current !== null)
                              setMobileTrackSwipeOffset(
                                Math.max(
                                  -220,
                                  Math.min(
                                    220,
                                    event.clientX - mobileTrackSwipeStartX.current,
                                  ),
                                ),
                              );
                          }
                        : undefined
                    }
                    onPointerUp={
                      !mobilePlayerLyricsOpen
                        ? (event) => {
                            const start = mobileTrackSwipeStartX.current;
                            mobileTrackSwipeStartX.current = null;
                            setMobileTrackIsDragging(false);
                            const delta = event.clientX - (start ?? event.clientX);
                            const commitThreshold = Math.max(
                              72,
                              event.currentTarget.clientWidth * 0.22,
                            );
                            setMobileTrackSwipeOffset(0);
                            if (start === null) return;
                            if (delta <= -commitThreshold) {
                              mobileTrackSwipeMoved.current = true;
                              void run(api.next);
                            } else if (delta >= commitThreshold) {
                              mobileTrackSwipeMoved.current = true;
                              void run(api.previous);
                            }
                          }
                        : undefined
                    }
                    onPointerCancel={() => {
                      mobileTrackSwipeStartX.current = null;
                      setMobileTrackIsDragging(false);
                      setMobileTrackSwipeOffset(0);
                    }}
                  >
                    {!mobilePlayerLyricsOpen && (
                      <>
                        {mobileSwipeNextTrack && (
                          <div
                            className="mobile-player-swipe-preview mobile-player-swipe-preview-next"
                            aria-hidden="true"
                          >
                            <Cover
                              className="mobile-player-cover"
                              keys={[mobileSwipeNextTrack.artworkKey]}
                            />
                          </div>
                        )}
                        {mobileSwipePreviousTrack && (
                          <div
                            className="mobile-player-swipe-preview mobile-player-swipe-preview-previous"
                            aria-hidden="true"
                          >
                            <Cover
                              className="mobile-player-cover"
                              keys={[mobileSwipePreviousTrack.artworkKey]}
                            />
                          </div>
                        )}
                      </>
                    )}
                    {mobilePlayerLyricsOpen ? (
                      <div className="mobile-player-inline-lyrics">
                        <LyricsView
                          track={footerTrack}
                          text={lyricsText ?? ""}
                          positionMs={player.positionMs}
                          offsetMs={lyricsOffsetMs}
                          source={lyricsSource}
                          loading={lyricsLoading}
                          expanded
                          onImported={(result) =>
                            handleLyricsImported(footerTrack.id, result)
                          }
                          onOffsetSaved={setLyricsOffsetMs}
                          onExpand={() => setMobileLyricsExpanded(true)}
                          onClose={() => setMobilePlayerLyricsOpen(false)}
                          onSeek={(positionMs) =>
                            void run(() => api.seek(positionMs))
                          }
                        />
                      </div>
                    ) : (
                      <button
                        className="mobile-player-cover-button"
                        aria-label={
                          footerTrack.hasLyrics ? "Show lyrics" : "Album art"
                        }
                        onClick={() => {
                          if (mobileTrackSwipeMoved.current) {
                            mobileTrackSwipeMoved.current = false;
                            return;
                          }
                          if (footerTrack.hasLyrics)
                            setMobilePlayerLyricsOpen(true);
                        }}
                      >
                        <Cover
                          className="mobile-player-cover"
                          keys={[footerTrack.artworkKey]}
                        />
                      </button>
                    )}
                  </div>
                  {footerTrack.hasLyrics && !mobilePlayerLyricsOpen && (
                    <LyricsView
                      track={footerTrack}
                      text={lyricsText ?? ""}
                      positionMs={player.positionMs}
                      isPlaying={player.isPlaying}
                      offsetMs={lyricsOffsetMs}
                      preview
                      onExpand={() => setMobilePlayerLyricsOpen(true)}
                    />
                  )}
                </div>
                <div className="mobile-player-controls-column">
                  <div className="mobile-player-track">
                    <div>
                      <strong>{footerTrack.title}</strong>
                      <span className="mobile-player-track-meta">
                        {footerTrack.hasLyrics && <LyricsBadge />}
                        <span>{footerTrack.artist}</span>
                      </span>
                    </div>
                    <button
                      className={
                        favorites.includes(footerTrack.id) ? "favorite" : ""
                      }
                      aria-label="Toggle favorite"
                      onClick={() => toggleFavorite(footerTrack.id)}
                    >
                      <Heart
                        size={24}
                        fill={
                          favorites.includes(footerTrack.id)
                            ? "url(#michoplay-brand-gradient)"
                            : "none"
                        }
                      />
                    </button>
                  </div>
                  <div className="mobile-seek">
                    <input
                      type="range"
                      min="0"
                      max={Math.max(1, player.durationMs)}
                      value={Math.min(
                        seekPreviewMs ?? player.positionMs,
                        player.durationMs,
                      )}
                      style={
                        {
                          "--range-value": `${Math.min(100, player.durationMs ? ((seekPreviewMs ?? player.positionMs) / player.durationMs) * 100 : 0)}%`,
                        } as CSSProperties
                      }
                      aria-label="Seek"
                      disabled={!current}
                      onChange={(event) => previewSeek(Number(event.target.value))}
                      onPointerUp={(event) =>
                        void commitSeek(Number(event.currentTarget.value))
                      }
                      onKeyUp={(event) =>
                        void commitSeek(Number(event.currentTarget.value))
                      }
                    />
                    <div>
                      <span>{time(seekPreviewMs ?? player.positionMs)}</span>
                      <span>{time(player.durationMs)}</span>
                    </div>
                  </div>
                  <div className="mobile-player-controls">
                    <button
                      className={`shuffle-control ${player.shuffle ? "active" : ""}`}
                      aria-label="Shuffle"
                      onClick={() => void toggleShuffle()}
                    >
                      <Shuffle size={22} />
                    </button>
                    <button
                      aria-label="Previous track"
                      onClick={() => void run(api.previous)}
                    >
                      <SkipBack size={27} fill="currentColor" />
                    </button>
                    <button
                      className="mobile-big-play"
                      aria-label={player.isPlaying ? "Pause" : "Play"}
                      onClick={() =>
                        void run(
                          current ? api.toggle : () => api.play(footerTrack.id),
                        )
                      }
                    >
                      {player.isPlaying ? (
                        <Pause size={28} fill="currentColor" />
                      ) : (
                        <Play size={28} fill="currentColor" />
                      )}
                    </button>
                    <button
                      aria-label="Next track"
                      onClick={() => void run(api.next)}
                    >
                      <SkipForward size={27} fill="currentColor" />
                    </button>
                    <button
                      className={`repeat-control ${player.repeatMode !== "off" ? "active" : ""}`}
                      aria-label={`Repeat ${player.repeatMode}`}
                      onClick={() => void run(api.repeat)}
                    >
                      ↻
                      {player.repeatMode === "one" && (
                        <small className="repeat-one-badge">1</small>
                      )}
                    </button>
                  </div>
                  <div className="mobile-player-actions has-lyrics">
                    <button
                      className={`mobile-player-timer ${player.sleepTimerRemainingMs !== null || player.sleepTimerAtTrackEnd ? "active" : ""}`}
                      aria-label={
                        player.sleepTimerRemainingMs !== null
                          ? `Sleep timer: ${sleepTimerLabel(player.sleepTimerRemainingMs)} remaining`
                          : player.sleepTimerAtTrackEnd
                            ? "Sleep timer: end of track"
                            : "Set sleep timer"
                      }
                      onClick={() => setMobileSleepTimerOpen(true)}
                    >
                      <Timer size={22} />
                      {(player.sleepTimerRemainingMs !== null ||
                        player.sleepTimerAtTrackEnd) && (
                        <span>
                          {player.sleepTimerAtTrackEnd
                            ? "Track end"
                            : sleepTimerLabel(player.sleepTimerRemainingMs!)}
                        </span>
                      )}
                    </button>
                    <button
                      className={`mobile-lyrics-trigger ${mobilePlayerLyricsOpen ? "active" : ""}`}
                      aria-label={
                        mobilePlayerLyricsOpen ? "Close lyrics" : "Show lyrics"
                      }
                      aria-pressed={mobilePlayerLyricsOpen}
                      title={mobilePlayerLyricsOpen ? "Close lyrics" : "Lyrics"}
                      onClick={() => setMobilePlayerLyricsOpen((open) => !open)}
                    >
                      <Mic2 size={22} />
                    </button>
                    <button aria-label="Volume" title="Volume" onClick={() => void run(() => api.nativePlayerSheet("volume", player.volume, equalizerBands, equalizerEnabled))}><Volume2 size={22} /></button>
                    <button aria-label="Equalizer" title="Equalizer" onClick={() => void run(() => api.nativePlayerSheet("equalizer", player.volume, equalizerBands, equalizerEnabled))}><ListFilter size={22} /></button>
                    <button
                      aria-label="Show queue"
                      onClick={() => setMobileQueueOpen(true)}
                    >
                      <ListMusic size={22} />
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="mobile-player-empty">
              <Music2 size={36} />
              <strong>Nothing playing</strong>
              <span>Choose a song from your library.</span>
              <button
                onClick={() => {
                  setMobilePlayerOpen(false);
                  setMobileTab("library");
                }}
              >
                Open library
              </button>
            </div>
          )}
        </section>
      )}
      {isAndroid && mobilePlayerOpen && (
        <MobileNav
          mobileTab={mobileTab}
          section={page.section}
          downloadCount={mobileDownloadBadgeCount}
          downloadNavRef={downloadNavRef}
          onHome={() => setMobileTab("home")}
          onLibrary={() => setMobileTab("library")}
          onYoutube={openYoutubePage}
          onDownloads={openMobileDownloads}
          onSearch={() => setMobileTab("search")}
        />
      )}
      {isAndroid && mobileLyricsExpanded && footerTrack && (
        <div className="mobile-lyrics-fullscreen">
          <Cover
            className="mobile-lyrics-screen-art"
            keys={[footerTrack.artworkKey]}
          />
          <header>
            <button
              aria-label="Close lyrics"
              title="Close lyrics"
              onClick={() => setMobileLyricsExpanded(false)}
            >
              <ChevronDown size={23} />
            </button>
            <span>
              <strong>{footerTrack.title}</strong>
              <small>{footerTrack.artist}</small>
            </span>
          </header>
          <LyricsView
            track={footerTrack}
            text={lyricsText ?? ""}
            positionMs={player.positionMs}
            isPlaying={player.isPlaying}
            offsetMs={lyricsOffsetMs}
            source={lyricsSource}
            loading={lyricsLoading}
            audioAmplitude={audioAmplitude}
            expanded
            onImported={(result) =>
              handleLyricsImported(footerTrack.id, result)
            }
            onOffsetSaved={setLyricsOffsetMs}
            onSeek={(positionMs) => void run(() => api.seek(positionMs))}
          />
        </div>
      )}
      {isAndroid && mobileLibraryActionsOpen && (
        <div
          className="mobile-sheet-layer"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget)
              setMobileLibraryActionsOpen(false);
          }}
        >
          <section
            className="mobile-library-action-sheet"
            style={mobileSheetStyle("library")}
            onPointerDown={(event) => beginMobileSheetDrag(event, "library")}
            onPointerMove={(event) => moveMobileSheetDrag(event, "library")}
            onPointerUp={() => finishMobileSheetDrag("library", () => setMobileLibraryActionsOpen(false))}
            onPointerCancel={() => cancelMobileSheetDrag("library")}
            onClickCapture={captureMobileSheetClick}
            role="dialog"
            aria-modal="true"
            aria-label="Add to your library"
          >
            <div
              className="mobile-sheet-handle"
              onPointerDown={(event) => beginMobileSheetDrag(event, "library")}
              onPointerMove={(event) => moveMobileSheetDrag(event, "library")}
              onPointerUp={() =>
                finishMobileSheetDrag("library", () =>
                  setMobileLibraryActionsOpen(false),
                )
              }
              onPointerCancel={() => cancelMobileSheetDrag("library")}
            />
            <h2>Add to your library</h2>
            <button
              onClick={() => {
                setMobileLibraryActionsOpen(false);
                newPlaylist();
              }}
            >
              <ListMusic size={21} />
              <strong>Create playlist</strong>
              <ChevronRight size={18} />
            </button>
            <button
              onClick={() => {
                setMobileLibraryActionsOpen(false);
                void chooseAndroidAudioFiles();
              }}
            >
              <FolderOpen size={21} />
              <strong>Import music</strong>
              <ChevronRight size={18} />
            </button>
          </section>
        </div>
      )}
      {isAndroid && mobileQueueOpen && (
        <div
          className="mobile-sheet-layer"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) setMobileQueueOpen(false);
          }}
        >
          <section
            className="mobile-queue-sheet"
            style={mobileSheetStyle("queue")}
            onPointerDown={(event) => beginMobileSheetDrag(event, "queue")}
            onPointerMove={(event) => moveMobileSheetDrag(event, "queue")}
            onPointerUp={() => finishMobileSheetDrag("queue", () => setMobileQueueOpen(false))}
            onPointerCancel={() => cancelMobileSheetDrag("queue")}
            onClickCapture={captureMobileSheetClick}
            role="dialog"
            aria-modal="true"
            aria-label="Playback queue"
          >
            <div
              className="mobile-sheet-handle"
              role="presentation"
              onPointerDown={(event) => beginMobileSheetDrag(event, "queue")}
              onPointerMove={(event) => moveMobileSheetDrag(event, "queue")}
              onPointerUp={() =>
                finishMobileSheetDrag("queue", () => setMobileQueueOpen(false))
              }
              onPointerCancel={() => cancelMobileSheetDrag("queue")}
            />
            <div className="mobile-queue-heading">
              <div>
                <h2>Queue</h2>
              </div>
              <div className="mobile-queue-heading-actions">
                <button
                  className="mobile-edit-queue"
                  onClick={() => setMobileQueueEditing((editing) => !editing)}
                >
                  {mobileQueueEditing ? "Done" : "Edit"}
                </button>
                <button
                  className="mobile-close-sheet"
                  aria-label="Close queue"
                  onClick={() => setMobileQueueOpen(false)}
                >
                  <X size={20} />
                </button>
              </div>
            </div>
            {footerTrack && (
              <div className="mobile-queue-current-sticky">
                <div className="mobile-queue-current">
                  <span className="mobile-queue-section-label">
                    Now playing
                  </span>
                  <div className="mobile-queue-row current">
                    <Cover
                      className="mobile-queue-cover"
                      keys={[footerTrack.artworkKey]}
                    />
                    <span>
                      <strong>{footerTrack.title}</strong>
                      <small>{footerTrack.artist}</small>
                    </span>
                    <button
                      className="mobile-queue-play"
                      aria-label="Play current song"
                      onClick={() =>
                        void run(
                          current ? api.toggle : () => api.play(footerTrack.id),
                        )
                      }
                    >
                      {player.isPlaying ? (
                        <Pause size={20} fill="currentColor" />
                      ) : (
                        <Play size={20} fill="currentColor" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}
            <div className="mobile-queue-next-divider" role="separator">
              <span>Next up</span>
            </div>
            <div className="mobile-queue-list" ref={mobileQueueListRef}>
              {visibleQueue.map((id, index) => {
                const track = trackMap.get(id);
                const reorder = mobileQueueReorder;
                const dragged = reorder?.from === index;
                const shifting =
                  reorder?.active &&
                  !dragged &&
                  (reorder.from < reorder.to
                    ? index > reorder.from && index <= reorder.to
                    : index >= reorder.to && index < reorder.from);
                const swipe =
                  mobileQueueSwipe?.index === index ? mobileQueueSwipe : null;
                const rowStyle = {
                  "--queue-drag-offset": dragged
                    ? `${reorder.offset}px`
                    : "0px",
                  "--queue-shift-y": shifting
                    ? `${reorder.from < reorder.to ? -reorder.rowHeight : reorder.rowHeight}px`
                    : "0px",
                  "--queue-swipe-x": `${swipe?.offset ?? 0}px`,
                  "--queue-swipe-progress": swipe
                    ? Math.min(
                        1,
                        Math.abs(swipe.offset) /
                          (swipe.width * queueSwipeRemoveThreshold),
                      )
                    : 0,
                } as CSSProperties;
                return track ? (
                  <div
                    className={`mobile-queue-row ${dragged ? "dragging" : ""} ${reorder?.to === index && reorder.from !== index ? "drop-target" : ""} ${swipe ? (swipe.releasing ? "swipe-releasing" : "swiping") : ""} ${swipe && swipe.offset !== 0 ? (swipe.offset < 0 ? "swipe-left" : "swipe-right") : ""}`}
                    style={rowStyle}
                    data-queue-index={index}
                    key={id}
                  >
                    <span className="mobile-queue-swipe-hint" aria-hidden="true">
                      <Trash2 size={18} />
                      <Trash2 size={18} />
                    </span>
                    <button
                      className="mobile-queue-song"
                      onClick={() => void run(() => api.play(id))}
                      onPointerDown={(event) =>
                        beginMobileQueueSwipe(event, index)
                      }
                      onPointerMove={moveMobileQueueSwipe}
                      onPointerUp={finishMobileQueueSwipe}
                      onPointerCancel={cancelMobileQueueSwipe}
                    >
                      <Cover
                        className="mobile-queue-cover"
                        keys={[track.artworkKey]}
                      />
                      <span>
                        <strong>{track.title}</strong>
                        <small>
                          {track.hasLyrics && <LyricsBadge />}
                          {track.artist}
                        </small>
                      </span>
                    </button>
                    <div className="mobile-queue-order">
                      {mobileQueueEditing && (
                        <>
                          <button
                            aria-label={`Move ${track.title} up`}
                            disabled={index === 0}
                            onClick={() =>
                              void run(() => api.queueMove(index, index - 1))
                            }
                          >
                            <ChevronUp size={16} />
                          </button>
                          <button
                            aria-label={`Move ${track.title} down`}
                            disabled={index === player.queue.length - 1}
                            onClick={() =>
                              void run(() => api.queueMove(index, index + 1))
                            }
                          >
                            <ChevronDown size={16} />
                          </button>
                          <button
                            className="mobile-queue-remove"
                            aria-label={`Remove ${track.title} from the queue`}
                            onClick={() =>
                              void run(() => api.queueRemove(index))
                            }
                          >
                            <Trash2 size={16} />
                          </button>
                        </>
                      )}
                      <button
                        className="mobile-queue-drag-handle"
                        aria-label={`Drag to reorder ${track.title}`}
                        onPointerDown={(event) =>
                          beginMobileQueueReorder(event, index)
                        }
                        onPointerMove={moveMobileQueueReorder}
                        onPointerUp={finishMobileQueueReorder}
                        onPointerCancel={cancelMobileQueueReorder}
                      >
                        <GripVertical size={18} />
                      </button>
                      <button
                        className="mobile-queue-actions menu-trigger"
                        aria-label={`Actions for ${track.title}`}
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) =>
                          openTrackMenuAt(
                            track,
                            event.currentTarget.getBoundingClientRect(),
                            index,
                          )
                        }
                      >
                        <MoreHorizontal size={18} />
                      </button>
                    </div>
                  </div>
                ) : null;
              })}
              {!queueExpanded && player.queue.length > visibleQueue.length && (
                <button
                  className="queue-expand-button"
                  onClick={() => setQueueExpanded(true)}
                >
                  Show all {player.queue.length} queued songs
                </button>
              )}
              {queueExpanded && player.queue.length > 80 && (
                <button
                  className="queue-expand-button"
                  onClick={() => setQueueExpanded(false)}
                >
                  Show fewer queued songs
                </button>
              )}
              {!footerTrack && !player.queue.length && (
                <p className="mobile-queue-empty">Your queue is empty.</p>
              )}
            </div>
            <div className="mobile-queue-tools">
              <button
                className={`shuffle-control ${player.shuffle ? "active" : ""}`}
                onClick={() => void toggleShuffle()}
              >
                <Shuffle size={22} />
                <span>Shuffle</span>
              </button>
              <button
                className={`repeat-control ${player.repeatMode !== "off" ? "active" : ""}`}
                onClick={() => void run(api.repeat)}
              >
                <span className="repeat-symbol">
                  ↻
                  {player.repeatMode === "one" && (
                    <small className="repeat-one-badge">1</small>
                  )}
                </span>
                <span>Repeat</span>
              </button>
              <button
                className={`full-mode-control ${player.sleepTimerRemainingMs !== null || player.sleepTimerAtTrackEnd ? "active" : ""}`}
                onClick={() => setMobileSleepTimerOpen(true)}
              >
                <Timer size={22} />
                <span>
                  {player.sleepTimerRemainingMs !== null
                    ? sleepTimerLabel(player.sleepTimerRemainingMs)
                    : player.sleepTimerAtTrackEnd
                      ? "Track end"
                      : "Timer"}
                </span>
              </button>
            </div>
          </section>
        </div>
      )}
      {isAndroid && mobileSleepTimerOpen && (
        <div
          className="mobile-sheet-layer sleep-timer-sheet-layer"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget)
              setMobileSleepTimerOpen(false);
          }}
        >
          <section
            className="mobile-sleep-timer-sheet"
            style={mobileSheetStyle("timer")}
            onPointerDown={(event) => beginMobileSheetDrag(event, "timer")}
            onPointerMove={(event) => moveMobileSheetDrag(event, "timer")}
            onPointerUp={() => finishMobileSheetDrag("timer", () => setMobileSleepTimerOpen(false))}
            onPointerCancel={() => cancelMobileSheetDrag("timer")}
            onClickCapture={captureMobileSheetClick}
            role="dialog"
            aria-modal="true"
            aria-label="Sleep timer"
          >
            <div
              className="mobile-sheet-handle"
              onPointerDown={(event) => beginMobileSheetDrag(event, "timer")}
              onPointerMove={(event) => moveMobileSheetDrag(event, "timer")}
              onPointerUp={() =>
                finishMobileSheetDrag("timer", () =>
                  setMobileSleepTimerOpen(false),
                )
              }
              onPointerCancel={() => cancelMobileSheetDrag("timer")}
            />
            <h2>Sleep timer</h2>
            {[
              [5, "5 minutes"],
              [10, "10 minutes"],
              [15, "15 minutes"],
              [30, "30 minutes"],
              [45, "45 minutes"],
              [60, "1 hour"],
            ].map(([minutes, label]) => (
              <button
                key={minutes}
                onClick={() => {
                  void run(() => api.sleepTimer(Number(minutes), false));
                  setMobileSleepTimerOpen(false);
                }}
              >
                {label}
              </button>
            ))}
            <button
              onClick={() => {
                void run(() => api.sleepTimer(null, true));
                setMobileSleepTimerOpen(false);
              }}
            >
              End of track
            </button>
            {(player.sleepTimerRemainingMs !== null ||
              player.sleepTimerAtTrackEnd) && (
              <button
                className="sleep-timer-cancel"
                onClick={() => {
                  void run(() => api.sleepTimer(null, false));
                  setMobileSleepTimerOpen(false);
                }}
              >
                Turn off timer
              </button>
            )}
          </section>
        </div>
      )}
      {isAndroid && playlistPicker && (
        <div
          className="mobile-sheet-layer"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) setPlaylistPicker(null);
          }}
        >
          <section
            className="mobile-playlist-sheet"
            style={mobileSheetStyle("playlists")}
            onPointerCancel={() => cancelMobileSheetDrag("playlists")}
            onClickCapture={captureMobileSheetClick}
            role="dialog"
            aria-modal="true"
            aria-label="Add to playlist"
          >
            <div
              className="mobile-sheet-handle"
              role="presentation"
              onPointerDown={(event) =>
                beginMobileSheetDrag(event, "playlists")
              }
              onPointerMove={(event) => moveMobileSheetDrag(event, "playlists")}
              onPointerUp={() =>
                finishMobileSheetDrag("playlists", () =>
                  setPlaylistPicker(null),
                )
              }
              onPointerCancel={() => cancelMobileSheetDrag("playlists")}
            />
            <div className="mobile-playlist-heading">
              <div>
                <h2>Add to playlist</h2>
                <small>{playlistPicker.title}</small>
              </div>
              <button
                className="mobile-close-sheet"
                aria-label="Close add to playlist"
                onClick={() => setPlaylistPicker(null)}
              >
                <X size={20} />
              </button>
            </div>
            {playlists.length > 6 && (
              <label className="playlist-find">
                <Search size={16} />
                <input
                  placeholder="Find a playlist"
                  aria-label="Find a playlist"
                  value={playlistSearch}
                  onChange={(event) => setPlaylistSearch(event.target.value)}
                />
              </label>
            )}
            <button
              className="mobile-playlist-new"
              onClick={() => {
                const track = playlistPicker;
                setPlaylistPicker(null);
                newPlaylist(track);
              }}
            >
              <Plus size={18} />
              New playlist
            </button>
            <div className="mobile-playlist-options">
              {matchingPlaylists.map((item) => (
                <button
                  key={item.id}
                  onClick={() => addToPlaylist(item, playlistPicker)}
                >
                  <ListMusic size={18} />
                  <span>
                    <strong>{item.name}</strong>
                    <small>
                      {playlistSongCount(item)}{" "}
                      {playlistSongCount(item) === 1 ? "song" : "songs"}
                    </small>
                  </span>
                  {item.trackIds.includes(playlistPicker.id) && (
                    <Check size={17} className="mobile-playlist-added" />
                  )}
                </button>
              ))}
              {!playlists.length && (
                <p className="mobile-queue-empty">
                  Create your first playlist above.
                </p>
              )}
              {Boolean(playlists.length) &&
                !matchingPlaylists.length && (
                  <p className="mobile-queue-empty">
                    No playlists match “{playlistSearch.trim()}”.
                  </p>
                )}
            </div>
          </section>
        </div>
      )}
      {menu &&
        createPortal(
          <>
            {isAndroid && (
              <button
                className="mobile-sheet-backdrop"
                aria-label="Close song actions"
                onClick={() => setMenu(null)}
              />
            )}
            <div
              ref={trackMenuRef}
              className={`action-menu track-menu ${isAndroid ? "mobile-action-sheet" : ""} ${submenuPlacement === "submenu-inline" ? "submenu-inline" : ""}`}
              onPointerDown={isAndroid ? (event) => beginMobileSheetDrag(event, "actions") : undefined}
              onPointerMove={isAndroid ? (event) => moveMobileSheetDrag(event, "actions") : undefined}
              onPointerUp={isAndroid ? () => finishMobileSheetDrag("actions", () => setMenu(null)) : undefined}
              onPointerCancel={isAndroid ? () => cancelMobileSheetDrag("actions") : undefined}
              onClickCapture={isAndroid ? captureMobileSheetClick : undefined}
              role="menu"
              style={
                isAndroid
                  ? { ...mobileSheetStyle("actions"), left: 0, top: "auto" }
                  : { left: menu.x, top: menu.y }
              }
            >
              {isAndroid && (
                <div className="mobile-action-heading">
                  <div
                    className="mobile-sheet-handle"
                    role="presentation"
                    onPointerDown={(event) =>
                      beginMobileSheetDrag(event, "actions")
                    }
                    onPointerMove={(event) =>
                      moveMobileSheetDrag(event, "actions")
                    }
                    onPointerUp={() =>
                      finishMobileSheetDrag("actions", () => setMenu(null))
                    }
                    onPointerCancel={() => cancelMobileSheetDrag("actions")}
                  />
                  <div className="mobile-action-track">
                    {activeCloudMenuSong?.image_url
                      ? <img className="mobile-queue-cover" src={activeCloudMenuSong.image_url} alt="" />
                      : <Cover className="mobile-queue-cover" keys={[menu.track.artworkKey]} />}
                    <span>
                      <strong>{menu.track.title}</strong>
                      <small>{menu.track.artist}</small>
                    </span>
                  </div>
                </div>
              )}
              {activeCloudMenuSong ? (
                selectedPlaylist ? <button role="menuitem" onClick={() => {
                  confirmRemoveCloudPlaylistSong(selectedPlaylist, activeCloudMenuSong);
                  setMenu(null);
                }}>
                  <Trash2 size={15} />
                  Remove from playlist
                </button> : null
              ) : <>
              <button
                role="menuitem"
                onClick={() => openMetadataEditor(menu.track)}
              >
                <Pencil size={15} />
                Edit metadata
              </button>
              <button role="menuitem" onClick={() => void shareSong(menu.track)}>
                <Share2 size={15} />
                Share song
              </button>
              {isAndroid ? (
                <button
                  role="menuitem"
                  onClick={() => {
                    const track = menu.track;
                    setMenu(null);
                    setPlaylistSearch("");
                    setPlaylistPicker(track);
                  }}
                >
                  <Plus size={15} />
                  Add to playlist
                  <ChevronRight size={14} className="menu-arrow" />
                </button>
              ) : (
              <div
                className="playlist-menu-wrap"
                onMouseEnter={() => setPlaylistSubmenu(true)}
                onMouseLeave={() => setPlaylistSubmenu(false)}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget))
                    setPlaylistSubmenu(false);
                }}
              >
                <button
                  role="menuitem"
                  aria-expanded={playlistSubmenu}
                  onClick={() => setPlaylistSubmenu(true)}
                >
                  <Plus size={15} />
                  Add to playlist
                  <ChevronRight size={14} className="menu-arrow" />
                </button>
                {playlistSubmenu && (
                  <div
                    ref={playlistSubmenuRef}
                    className={`playlist-submenu ${submenuPlacement}`}
                  >
                    <label className="playlist-find">
                      <Search size={15} />
                      <input
                        autoFocus
                        placeholder="Find a playlist"
                        aria-label="Find a playlist"
                        value={playlistSearch}
                        onChange={(event) =>
                          setPlaylistSearch(event.target.value)
                        }
                      />
                    </label>
                    <button onClick={() => newPlaylist(menu.track)}>
                      <ListMusic size={15} />
                      New playlist
                    </button>
                    <div className="menu-separator" />
                    <div className="playlist-options">
                      {matchingPlaylists.map((item) => (
                        <button
                          key={item.id}
                          onClick={() => addToPlaylist(item, menu.track)}
                        >
                          <ListMusic size={15} />
                          {item.name}
                        </button>
                      ))}
                    </div>
                    {!playlists.length && (
                      <p>Create your first playlist above.</p>
                    )}
                  </div>
                )}
              </div>
              )}
              {selectedPlaylist && (
                <button
                  role="menuitem"
                  onClick={() =>
                    confirmRemovePlaylistTrack(selectedPlaylist, menu.track)
                  }
                >
                  <Trash2 size={15} />
                  Remove from playlist
                </button>
              )}
              <button
                role="menuitem"
                onClick={() => {
                  toggleFavorite(menu.track.id);
                  setMenu(null);
                }}
              >
                <Heart size={15} />
                {favorites.includes(menu.track.id)
                  ? "Remove from favorites"
                  : "Save to favorites"}
              </button>
              {menu.queueIndex === undefined ? (
                <button
                  role="menuitem"
                  onClick={() => {
                    void run(() => api.queueAdd(menu.track.id));
                    setMenu(null);
                  }}
                >
                  <ListMusic size={15} />
                  Add to queue
                </button>
              ) : (
                <>
                  <button
                    role="menuitem"
                    onClick={() => {
                      void run(() => api.queueMove(menu.queueIndex!, 0));
                      setMenu(null);
                    }}
                  >
                    <ListMusic size={15} />
                    Play next
                  </button>
                  <button
                    className="action-danger"
                    role="menuitem"
                    onClick={() => {
                      void run(() => api.queueRemove(menu.queueIndex!));
                      setMenu(null);
                    }}
                  >
                    <Trash2 size={15} />
                    Remove from queue
                  </button>
                </>
              )}
              <button
                role="menuitem"
                onClick={() => {
                  playCollection(menu.track);
                  setMenu(null);
                }}
              >
                <Play size={15} />
                Play now
              </button>
              <button role="menuitem" onClick={() => hideTrack(menu.track)}>
                <EyeOff size={15} />
                Hide song
              </button>
              <button
                className="action-danger"
                role="menuitem"
                onClick={() => {
                  if (isAndroid) {
                    setMenu(null);
                    void deleteAudioTrack(menu.track);
                  } else confirmDeleteAudioTrack(menu.track);
                }}
              >
                <Trash2 size={15} />
                Delete from device
              </button>
              <div className="menu-separator" />
              <button
                role="menuitem"
                onClick={() =>
                  navigate({
                    section: "Artists",
                    detail: {
                      kind: "artist",
                      key: menu.track.artist,
                      title: menu.track.artist,
                    },
                  })
                }
              >
                <AudioLines size={15} />
                Go to artist
              </button>
              <button role="menuitem" onClick={() => void openLocalTrackRadio(menu.track)}>
                <Radio size={15} />
                Song radio
              </button>
              {menu.track.artist.trim() && !/^(unknown(?: artist)?|n\/a|none|null|-)$/i.test(menu.track.artist.trim()) && (
                <button role="menuitem" onClick={() => openLocalArtistsLike(menu.track)}>
                  <AudioLines size={15} />
                  Artists like this
                </button>
              )}
              </>}
            </div>
          </>,
          isAndroid ? (appFrameRef.current ?? document.body) : document.body,
        )}
      {updatePromptOpen && availableUpdate && (
        <div className="update-dialog-overlay">
          <section
            className="update-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="update-dialog-title"
            aria-describedby="update-dialog-description"
          >
            <header className="update-dialog-heading">
              <span className="update-dialog-title-copy">
                <h2 id="update-dialog-title">Update Available</h2>
                <p id="update-dialog-description">A new version is ready</p>
              </span>
            </header>
            <div
              className="update-version-comparison"
              aria-label={`Current version ${appVersion}; new version ${availableUpdate}`}
            >
              <div className="update-version-item">
                <span>Current</span>
                <strong>v{appVersion}</strong>
              </div>
              <ArrowRight size={20} aria-hidden="true" />
              <div className="update-version-item">
                <span>New</span>
                <strong>v{availableUpdate}</strong>
              </div>
            </div>
            <button
              className="update-install-button"
              onClick={openUpdateDownload}
            >
              <Download size={17} />
              Download
            </button>
            <button className="update-later-button" onClick={deferUpdatePrompt}>
              Later
            </button>
          </section>
        </div>
      )}
      {aboutOpen && (
        <div
          className="dialog-overlay"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) setAboutOpen(false);
          }}
        >
          <section
            className="about-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="about-title"
          >
            <div className="about-dialog-head">
              <span className="about-dialog-kicker">About</span>
              <button
                className="icon-button"
                aria-label="Close About"
                title="Close"
                onClick={() => setAboutOpen(false)}
              >
                <X size={19} />
              </button>
            </div>
            <div className="about-dialog-hero">
              <span className="about-mark">
                <AudioLines size={46} />
              </span>
              <h2 id="about-title">MichoPlay</h2>
              <span className="about-version-pill">Version {appVersion}</span>
              <div className="about-dialog-actions">
                <button onClick={() => openAboutUrl(michoplayGithubUrl)}>
                  <Github size={16} />
                  GitHub
                </button>
                <button onClick={() => openAboutUrl(michoplayIssueUrl)}>
                  <Bug size={16} />
                  Report issue
                </button>
              </div>
            </div>
            <section className="about-dialog-section">
              <h3>Links</h3>
              <div className="about-dialog-links">
                <button onClick={() => openAboutUrl(michoplayDeveloperUrl)}>
                  <Globe2 size={18} />
                  <span>Developer</span>
                  <ChevronRight size={17} />
                </button>
                <button onClick={() => openAboutUrl(michoplayWebsiteUrl)}>
                  <AudioLines size={18} />
                  <span>Website</span>
                  <ChevronRight size={17} />
                </button>
              </div>
            </section>
          </section>
        </div>
      )}
      {syncIssuesOpen && backendUser && (
        <div
          className="dialog-overlay"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) setSyncIssuesOpen(false);
          }}
        >
          <section
            className="playlist-dialog sync-issues-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sync-issues-title"
          >
            <div className="dialog-title">
              <h2 id="sync-issues-title">Sync issues</h2>
              <button className="icon-button" aria-label="Close sync issues" onClick={() => setSyncIssuesOpen(false)}>
                <X size={18} />
              </button>
            </div>
            {libraryOutbox.rejected(backendUser.id).length === 0 ? (
              <p className="sync-issues-empty">No sync issues to review.</p>
            ) : (
              <ul className="sync-issues-list">
                {libraryOutbox.rejected(backendUser.id).map((issue) => (
                  <li key={issue.id} className="sync-issue-row">
                    <div className="sync-issue-copy">
                      <strong>{describeSyncIssue(issue.change)}</strong>
                      <span>{issue.message}</span>
                    </div>
                    <div className="sync-issue-actions">
                      <button onClick={() => retrySyncIssue(issue.id, issue.change)}>Retry</button>
                      <button onClick={() => dismissSyncIssue(issue.id)}>Dismiss</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
      {metadataTrack && (
        <div
          className={`dialog-overlay metadata-overlay ${isAndroid ? "metadata-sheet-layer" : ""}`}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget && !metadataSaving)
              setMetadataTrack(null);
          }}
        >
          <form
            className={`playlist-dialog metadata-dialog ${isAndroid ? "mobile-metadata-sheet" : ""}`}
            onPointerDown={isAndroid ? beginMetadataSheetDrag : undefined}
            onPointerMove={isAndroid ? moveMetadataSheetDrag : undefined}
            onPointerUp={isAndroid ? endMetadataSheetDrag : undefined}
            onPointerCancel={isAndroid ? () => { metadataSheetDrag.current = null; setMetadataSheetDragging(false); setMetadataSheetDragY(0); } : undefined}
            onClickCapture={isAndroid ? captureMobileSheetClick : undefined}
            style={
              isAndroid
                ? ({
                    "--metadata-sheet-drag": `${metadataSheetDragY}px`,
                    transition: metadataSheetDragging ? "none" : undefined,
                  } as CSSProperties)
                : undefined
            }
            role="dialog"
            aria-modal="true"
            aria-labelledby="metadata-dialog-title"
            aria-busy={metadataSaving}
            onSubmit={(event) => {
              event.preventDefault();
              void saveMetadata();
            }}
          >
            {isAndroid && (
              <div
                className="metadata-sheet-handle"
                aria-hidden="true"
                onPointerDown={beginMetadataSheetDrag}
                onPointerMove={moveMetadataSheetDrag}
                onPointerUp={endMetadataSheetDrag}
                onPointerCancel={endMetadataSheetDrag}
              >
                <span />
              </div>
            )}
            <div className="dialog-title">
              <h2 id="metadata-dialog-title">Edit metadata</h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Close metadata editor"
                disabled={metadataSaving}
                onClick={() => setMetadataTrack(null)}
              >
                <X size={18} />
              </button>
            </div>
            <label>
              Title
              <input
                autoFocus
                required
                maxLength={500}
                value={metadataDraft.title}
                onChange={(event) =>
                  setMetadataDraft((draft) => ({
                    ...draft,
                    title: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              Artist
              <input
                required
                maxLength={500}
                value={metadataDraft.artist}
                onChange={(event) =>
                  setMetadataDraft((draft) => ({
                    ...draft,
                    artist: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              Album
              <input
                required
                maxLength={500}
                value={metadataDraft.album}
                onChange={(event) =>
                  setMetadataDraft((draft) => ({
                    ...draft,
                    album: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              Release date
              <input
                maxLength={500}
                placeholder="e.g. 2024 or 2024-05-12"
                value={metadataDraft.releaseDate}
                onChange={(event) =>
                  setMetadataDraft((draft) => ({
                    ...draft,
                    releaseDate: event.target.value,
                  }))
                }
              />
            </label>
            {metadataError && (
              <p className="metadata-error" role="alert">
                {metadataError}
              </p>
            )}
            <div className="metadata-actions">
              <button
                type="button"
                className="outline-button"
                disabled={metadataSaving}
                onClick={() => setMetadataTrack(null)}
              >
                Cancel
              </button>
              <button
                className="primary-button"
                type="submit"
                disabled={
                  metadataSaving ||
                  !metadataDraft.title.trim() ||
                  !metadataDraft.artist.trim() ||
                  !metadataDraft.album.trim()
                }
              >
                {metadataSaving ? "Saving…" : "Save changes"}
              </button>
            </div>
          </form>
        </div>
      )}
      {dialog && (
        <div
          className="dialog-overlay"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) setDialog(null);
          }}
        >
          <form
            className="playlist-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="playlist-dialog-title"
            onSubmit={(event) => {
              event.preventDefault();
              savePlaylist();
            }}
          >
            <div className="dialog-title">
              <h2 id="playlist-dialog-title">
                {dialog.playlist ? "Rename playlist" : "Create playlist"}
              </h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Close dialog"
                onClick={() => setDialog(null)}
              >
                <X size={18} />
              </button>
            </div>
            <label>
              Playlist name
              <input
                autoFocus
                required
                maxLength={120}
                value={playlistName}
                onChange={(event) => setPlaylistName(event.target.value)}
              />
            </label>
            {dialog.target && <p>“{dialog.target.title}” will be added.</p>}
            {dialog.tracks && (
              <p>
                {dialog.tracks.length} song
                {dialog.tracks.length === 1 ? "" : "s"} from “
                {dialog.sourceTitle}” will be added.
              </p>
            )}
            <button
              className="primary-button"
              type="submit"
              disabled={!playlistName.trim()}
            >
              {dialog.playlist ? "Save" : "Create playlist"}
            </button>
          </form>
        </div>
      )}
      {addSongsPlaylistId && (
        <div
          className="dialog-overlay add-songs-overlay"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget)
              setAddSongsPlaylistId(null);
          }}
        >
          <section
            className="add-songs-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-songs-title"
          >
            <div className="dialog-title">
              <h2 id="add-songs-title">Add songs</h2>
              <button
                className="icon-button"
                aria-label="Close song picker"
                onClick={() => setAddSongsPlaylistId(null)}
              >
                <X size={18} />
              </button>
            </div>
            <p className="add-songs-description">
              Choose songs for{" "}
              <strong>
                {playlists.find((item) => item.id === addSongsPlaylistId)
                  ?.name ?? "your playlist"}
              </strong>
              .
            </p>
            <label className="add-songs-search">
              <Search size={17} />
              <input
                type="text"
                aria-label="Search songs to add"
                placeholder="Search songs or artists"
                value={addSongsSearch}
                onChange={(event) => {
                  setAddSongsSearch(event.target.value);
                  setAddSongsVisibleLimit(100);
                }}
              />
              {addSongsSearch && (
                <button
                  type="button"
                  aria-label="Clear song search"
                  onClick={() => {
                    setAddSongsSearch("");
                    setAddSongsVisibleLimit(100);
                  }}
                >
                  <X size={15} />
                </button>
              )}
            </label>
            <div className="add-songs-list">
              {addSongsVisibleTracks.map((track) => {
                const alreadyAdded = addSongsAlreadyAddedSet.has(track.id);
                const selected = addSongsSelectedSet.has(track.id);
                return (
                  <button
                    type="button"
                    className={`add-songs-row ${selected ? "selected" : ""} ${alreadyAdded ? "already-added" : ""}`}
                    key={track.id}
                    disabled={alreadyAdded}
                    aria-pressed={selected}
                    onClick={() =>
                      setAddSongsSelected((prior) =>
                        selected
                          ? prior.filter((id) => id !== track.id)
                          : [...prior, track.id],
                      )
                    }
                  >
                    <Cover
                      className="add-songs-cover"
                      keys={[track.artworkKey]}
                    />
                    <span className="add-songs-copy">
                      <strong>{track.title}</strong>
                      <small>
                        {track.hasLyrics && <LyricsBadge />}
                        {track.artist}
                      </small>
                    </span>
                    {alreadyAdded ? (
                      <span className="add-songs-added">Added</span>
                    ) : (
                      <span className="add-songs-check">
                        {selected ? <Check size={17} /> : <Plus size={17} />}
                      </span>
                    )}
                  </button>
                );
              })}
              {addSongsVisibleTracks.length < addSongsFilteredTracks.length && (
                <button
                  type="button"
                  className="text-action add-songs-more"
                  onClick={() =>
                    setAddSongsVisibleLimit((prior) => prior + 100)
                  }
                >
                  Show more songs (
                  {addSongsFilteredTracks.length - addSongsVisibleTracks.length}{" "}
                  remaining)
                </button>
              )}
              {!tracks.length && (
                <p className="add-songs-empty">
                  Import music before adding songs to a playlist.
                </p>
              )}
              {!!tracks.length && !addSongsFilteredTracks.length && (
                <p className="add-songs-empty">
                  No songs match “{addSongsSearch}”. Try another title or
                  artist.
                </p>
              )}
            </div>
            <div className="add-songs-footer">
              <span className="add-songs-selected-count">
                {addSongsSelected.length} selected
              </span>
              <button
                type="button"
                className="primary-button add-songs-submit"
                disabled={!addSongsSelected.length}
                onClick={() => {
                  const ids = addSongsSelected;
                  setPlaylists((prior) =>
                    prior.map((item) =>
                      item.id === addSongsPlaylistId
                        ? {
                            ...item,
                            trackIds: [
                              ...item.trackIds,
                              ...ids.filter(
                                (id) => !item.trackIds.includes(id),
                              ),
                            ],
                          }
                        : item,
                    ),
                  );
                  setAddSongsPlaylistId(null);
                  showToast(
                    `Added ${ids.length} ${ids.length === 1 ? "song" : "songs"} to playlist.`,
                  );
                }}
              >
                {addSongsSelected.length
                  ? `Add ${addSongsSelected.length} ${addSongsSelected.length === 1 ? "song" : "songs"}`
                  : "Add songs"}
              </button>
            </div>
          </section>
        </div>
      )}
      {playlistSelection && (
        <PlaylistSelection
          playlist={playlistSelection}
          onClose={() => setPlaylistSelection(null)}
          onConfirm={(songs) => void queueSelectedPlaylistSongs(songs)}
        />
      )}
      {confirmation && (
        <div
          className="dialog-overlay"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget && !confirmationBusy)
              setConfirmation(null);
          }}
        >
          <section
            className="confirm-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
            aria-describedby={
              confirmationError
                ? "confirm-message confirm-error"
                : "confirm-message"
            }
            aria-busy={confirmationBusy}
          >
            <div className="dialog-title">
              <h2 id="confirm-title">{confirmation.title}</h2>
              <button
                className="icon-button"
                aria-label="Cancel"
                disabled={confirmationBusy}
                onClick={() => setConfirmation(null)}
              >
                <X size={18} />
              </button>
            </div>
            <p id="confirm-message">{confirmation.message}</p>
            {confirmationError && (
              <p id="confirm-error" className="confirm-error" role="alert">
                {confirmationError}
              </p>
            )}
            <div className="confirm-actions">
              <button
                className="outline-button"
                disabled={confirmationBusy}
                onClick={() => setConfirmation(null)}
              >
                Cancel
              </button>
              <button
                className="danger-button"
                disabled={confirmationBusy}
                onClick={() => void completeConfirmation()}
              >
                {confirmationBusy ? "Working…" : confirmation.label}
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
