import type { Track, YoutubeSearchResult } from "./api";
import { cleanDownloadMetadata } from "./downloads.ts";

export type CatalogueSong = { title: string; artist: string; durationSeconds?: number | null };

export function normalizeText(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const youtubeTitleNoise = new Set([
  "official",
  "audio",
  "video",
  "lyrics",
  "lyric",
  "visualizer",
  "provided",
  "vevo",
  "hd",
  "hq",
  "4k",
  "music",
]);
const matchingStopWords = new Set(["a", "an", "and", "the", "of", "to"]);

function matchWords(value: string) {
  return normalizeText(value)
    .split(/\s+/)
    .filter((word) => word && !matchingStopWords.has(word));
}

export function matchYoutubeSong(song: CatalogueSong, results: YoutubeSearchResult[]) {
  const titleWords = matchWords(song.title);
  const artistWords = matchWords(song.artist ?? "");
  if (!titleWords.length) return undefined;
  const wantedTitle = new Set(titleWords);
  const artistOnlyWords = new Set(
    artistWords.filter((word) => !wantedTitle.has(word)),
  );

  const ranked = results
    .filter((result) => !result.isPlaylist)
    .map((result) => {
      const candidateTitleWords = matchWords(result.title).filter(
        (word) =>
          (!youtubeTitleNoise.has(word) || wantedTitle.has(word)) &&
          !artistOnlyWords.has(word),
      );
      const candidateTitle = new Set(candidateTitleWords);
      const titleHits = titleWords.filter((word) =>
        candidateTitle.has(word),
      ).length;
      const titleCoverage = titleHits / titleWords.length;
      const titlePrecision =
        titleHits / Math.max(candidateTitleWords.length, 1);
      const candidateIdentity = new Set(
        matchWords(`${result.title} ${result.artist ?? ""}`),
      );
      const artistHits = artistWords.filter((word) =>
        candidateIdentity.has(word),
      ).length;
      const artistCoverage = artistWords.length
        ? artistHits / artistWords.length
        : 1;
      let score =
        titleCoverage * 0.78 +
        artistCoverage * 0.17 +
        Math.min(titlePrecision, 1) * 0.05;

      let durationIsPlausible = true;
      if (song.durationSeconds != null && result.durationSeconds != null) {
        const durationDifference = Math.abs(
          song.durationSeconds - result.durationSeconds,
        );
        if (durationDifference <= 12) score += 0.05;
        else if (durationDifference > 30)
          score -= Math.min(0.2, (durationDifference - 30) / 180);
        durationIsPlausible =
          durationDifference <= Math.max(60, song.durationSeconds * 0.25);
      }

      const hasArtistEvidence =
        artistWords.length === 0 ||
        artistCoverage >= (artistWords.length === 1 ? 1 : 0.34);
      const confident =
        titleCoverage >= 0.8 &&
        hasArtistEvidence &&
        durationIsPlausible &&
        score >= 0.74;
      return { result, score, confident };
    })
    .sort((left, right) => right.score - left.score);

  return ranked.find((match) => match.confident)?.result;
}

export function matchesLibrary(song: CatalogueSong, libraryTracks: Track[]) {
  const title = normalizeText(
    cleanDownloadMetadata(song.title, song.artist, true).title,
  );
  const artist = normalizeText(song.artist);
  return (
    Boolean(title) &&
    libraryTracks.some(
      (track) =>
        normalizeText(track.title) === title &&
        (!artist || normalizeText(track.artist) === artist),
    )
  );
}

/** Normalize library metadata once for fast discovery and search-result lookups. */
export function createLibraryTrackMatcher(libraryTracks: Track[]) {
  const titles = new Map<string, Track>();
  const identities = new Map<string, Track>();
  for (const track of libraryTracks) {
    const title = normalizeText(track.title);
    const artist = normalizeText(track.artist);
    if (!titles.has(title)) titles.set(title, track);
    const identity = `${title}\0${artist}`;
    if (!identities.has(identity)) identities.set(identity, track);
  }
  return (song: CatalogueSong) => {
    const title = normalizeText(cleanDownloadMetadata(song.title, song.artist, true).title);
    const artist = normalizeText(song.artist);
    return title ? (artist ? identities.get(`${title}\0${artist}`) : titles.get(title)) : undefined;
  };
}

/** Normalize once rather than scanning the library for every visible result. */
export function createLibraryMatcher(libraryTracks: Track[]) {
  const findTrack = createLibraryTrackMatcher(libraryTracks);
  return (song: CatalogueSong) => Boolean(findTrack(song));
}

export function songQuery(song: CatalogueSong) {
  return [song.title, song.artist].filter(Boolean).join(" ").slice(0, 190);
}
