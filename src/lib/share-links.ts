import { backend } from "./backend";
import { normalizeText } from "./catalogue-downloads";

export type SharedLinkReference = { type: "song" | "playlist"; token: string };

const unknownArtists = new Set(["unknown", "unknown artist", "artist unknown", "n a", "na", "not available", "no artist", "unknown performer", "none", "null", "undefined"]);

export function isKnownArtist(artist: string | null | undefined): artist is string {
  const normalized = normalizeText(artist ?? "");
  return Boolean(normalized) && !unknownArtists.has(normalized);
}

function appScheme(): string | null {
  const configured = import.meta.env.VITE_MICHOPLAY_APP_SCHEME?.trim().replace(/:$/, "");
  return configured && /^[a-z][a-z0-9+.-]*$/i.test(configured) ? configured : null;
}

export function sharedLinkFromUrl(value: string): SharedLinkReference | null {
  try {
    const url = new URL(value);
    const scheme = appScheme();
    if (!scheme || url.protocol !== `${scheme}:` || url.hostname !== "share") return null;
    const [, type, token, ...extra] = url.pathname.split("/");
    if ((type !== "song" && type !== "playlist") || !token || extra.length || !/^[A-Za-z0-9]{32,96}$/.test(token)) return null;
    return { type, token };
  } catch {
    return null;
  }
}

export const shareLinks = {
  async song(song: { title: string; artist: string }): Promise<string> {
    if (!isKnownArtist(song.artist)) throw new Error("Add a valid artist before sharing this song.");
    return (await backend.shareSong({ title: song.title, artist: song.artist })).share_url;
  },
  async playlist(title: string, songs: { title: string; artist: string }[]): Promise<string> {
    const shareableSongs = songs.filter((song) => isKnownArtist(song.artist));
    if (!shareableSongs.length) throw new Error("Add songs with known artists before sharing this playlist.");
    return (await backend.sharePlaylist({
      title,
      songs: shareableSongs.map((song) => ({ title: song.title, artist: song.artist })),
    })).share_url;
  },
};
