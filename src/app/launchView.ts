import { stored } from "../lib/storage";
import { trackSortOptions } from "./types";
import type { Page, Section, TrackSort } from "./types";

export type LaunchView = {
  page: Page;
  mobileTab: "home" | "search" | "library" | "youtube" | "downloads";
  search: string;
  inlineSearch: string;
  searchOpen: boolean;
  playlistSearchOpen: boolean;
  sortBy: TrackSort;
  scrollTop: number;
  scrollLeft: number;
};

export function loadLaunchView(): LaunchView {
  const fallback: LaunchView = {
    page: { section: "Home" }, mobileTab: "home", search: "", inlineSearch: "",
    searchOpen: false, playlistSearchOpen: false, sortBy: "recentlyAdded",
    scrollTop: 0, scrollLeft: 0,
  };
  const saved = stored<Partial<LaunchView> | null>("launch-view", null);
  if (!saved || typeof saved !== "object") return fallback;
  const sections: Section[] = ["Home", "Songs", "Albums", "Artists", "Playlists", "Folders", "Favorites", "Recently Played", "Discover", "Spotify", "Replay", "Settings"];
  if (!saved.page || !sections.includes(saved.page.section)) return fallback;
  const detail = saved.page.detail;
  const page: Page = { section: saved.page.section };
  if (detail && ["folder", "album", "artist", "playlist"].includes(detail.kind) &&
      typeof detail.key === "string" && typeof detail.title === "string") page.detail = detail;
  return {
    page,
    mobileTab: ["home", "search", "library", "youtube", "downloads"].includes(saved.mobileTab ?? "") ? saved.mobileTab! : "home",
    search: typeof saved.search === "string" ? saved.search : "",
    inlineSearch: typeof saved.inlineSearch === "string" ? saved.inlineSearch : "",
    searchOpen: saved.searchOpen === true,
    playlistSearchOpen: saved.playlistSearchOpen === true,
    sortBy: trackSortOptions.some(({ key }) => key === saved.sortBy) ? saved.sortBy! : fallback.sortBy,
    scrollTop: Number.isFinite(saved.scrollTop) ? Math.max(0, saved.scrollTop!) : 0,
    scrollLeft: Number.isFinite(saved.scrollLeft) ? Math.max(0, saved.scrollLeft!) : 0,
  };
}
