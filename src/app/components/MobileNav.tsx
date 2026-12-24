import type { RefObject } from "react";
import { Download, Home, Library, Music2, Search } from "lucide-react";
import type { Section } from "../types";

type Props = {
  mobileTab: "home" | "search" | "library" | "youtube" | "downloads";
  section: Section;
  downloadCount: number;
  downloadNavRef: RefObject<HTMLButtonElement | null>;
  onHome: () => void;
  onSongs: () => void;
  onLibrary: () => void;
  onDownloads: () => void;
  onSearch: () => void;
};

export function MobileNav({
  mobileTab,
  section,
  downloadCount,
  downloadNavRef,
  onHome,
  onSongs,
  onLibrary,
  onDownloads,
  onSearch,
}: Props) {
  // Home and Songs share the "home" tab, so each also checks the section to
  // keep both from highlighting at once.
  const onHomeTab = mobileTab === "home" && section !== "Settings";
  return (
    <>
      <nav
        className={`mobile-bottom-nav ${section === "Settings" ? "settings-open" : ""}`}
        aria-label="Main navigation"
      >
        <button
          className={onHomeTab && section !== "Songs" ? "active" : ""}
          onClick={onHome}
        >
          <Home size={22} />
          <span>Home</span>
        </button>
        <button
          className={onHomeTab && section === "Songs" ? "active" : ""}
          onClick={onSongs}
        >
          <Music2 size={22} />
          <span>Songs</span>
        </button>
        <button
          className={mobileTab === "library" ? "active" : ""}
          onClick={onLibrary}
        >
          <Library size={22} />
          <span>Library</span>
        </button>
        <button
          ref={downloadNavRef}
          className={`mobile-downloads-nav ${mobileTab === "downloads" ? "active" : ""}`}
          aria-label={
            downloadCount
              ? `Downloads, ${downloadCount} active or new`
              : "Downloads"
          }
          onClick={onDownloads}
        >
          <Download size={22} />
          {downloadCount > 0 && (
            <span className="mobile-download-badge" aria-hidden="true">
              {downloadCount > 99 ? "99+" : downloadCount}
            </span>
          )}
          <span>Downloads</span>
        </button>
        <button
          className={`mobile-nav-search ${mobileTab === "search" ? "active" : ""} ${section === "Settings" ? "settings-open" : ""}`}
          aria-label="Search"
          aria-pressed={mobileTab === "search"}
          onClick={onSearch}
        >
          <Search size={24} />
          <span>Search</span>
        </button>
      </nav>
    </>
  );
}
