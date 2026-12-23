import type {
  Period,
  Recap,
  ReplaySnapshot,
  ReplayTrack,
  Story,
} from "./types";
export const number = (value: number) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(value);
export const minutes = (recap: Recap) =>
  Math.floor(recap.totalListenedMs / 60_000);
export const replaySequence: Story[] = [
  {
    id: "intro",
    title: "Replay",
    duration: 6_000,
  },
  {
    id: "minutes",
    title: "Listening time",
    duration: 6_000,
  },
  {
    id: "tracks",
    title: "On repeat",
    duration: 7_000,
  },
  {
    id: "artists",
    title: "Top artists",
    duration: 7_000,
  },
  {
    id: "genres",
    title: "Genres",
    duration: 7_000,
  },
  {
    id: "habits",
    title: "Listening habits",
    duration: 7_000,
  },
  {
    id: "personality",
    title: "Personality",
    duration: 7_000,
  },
  {
    id: "milestones",
    title: "Milestones",
    duration: 6_000,
  },
  {
    id: "summary",
    title: "Summary",
    duration: 7_000,
  },
];
export function localDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function parseDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00`);
  return Number.isFinite(date.getTime()) && localDate(date) === value
    ? date
    : null;
}
export function dateRange(
  period: Period,
  from: string,
  until: string,
  now = new Date(),
) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let end = Math.ceil(now.getTime() / 60_000) * 60_000;
  if (period === "week")
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  if (period === "month") start.setDate(1);
  if (period === "year") {
    start.setMonth(0);
    start.setDate(1);
  }
  if (period === "all") start.setTime(0);
  if (period === "custom") {
    const first = parseDate(from),
      last = parseDate(until);
    if (!first || !last || first > last || first > now || last > now)
      return null;
    last.setDate(last.getDate() + 1);
    start.setTime(first.getTime());
    end = Math.min(end, last.getTime());
  }
  return { start: start.getTime(), end };
}
export function periodLabel(
  period: Period,
  from: string,
  until: string,
  now = new Date(),
) {
  if (period === "custom") return `${from} to ${until}`;
  return {
    week: "This week",
    month: now.toLocaleDateString(undefined, {
      month: "long",
      year: "numeric",
    }),
    year: String(now.getFullYear()),
    all: "All your listening",
  }[period];
}
export function personality(recap: Recap) {
  const night = recap.hours.reduce(
    (sum, ms, hour) => sum + (hour >= 22 || hour < 5 ? ms : 0),
    0,
  );
  if (night > recap.totalListenedMs * 0.45)
    return {
      name: "The night owl",
      description: "When the world gets quiet, your music turns up.",
      shape: 5,
    };
  if (recap.topGenres.length >= 5)
    return {
      name: "The genre wanderer",
      description: "One sound could never contain your curiosity.",
      shape: 9,
    };
  if (recap.uniqueTracks / Math.max(1, recap.totalPlays) > 0.65)
    return {
      name: "The explorer",
      description: "Your next favorite is always waiting to be found.",
      shape: 7,
    };
  if ((recap.topArtists[0]?.plays ?? 0) / Math.max(1, recap.totalPlays) > 0.4)
    return {
      name: "The loyal listener",
      description: "Some connections sound better with every play.",
      shape: 4,
    };
  return {
    name: "The rhythm keeper",
    description: "You keep finding a little room for music.",
    shape: 6,
  };
}
export function favoriteHour(recap: Recap) {
  const hour = recap.hours.indexOf(Math.max(...recap.hours));
  const date = new Date(2000, 0, 1, hour);
  return date.toLocaleTimeString(undefined, { hour: "numeric" });
}
export const milestones = [
  1, 10, 25, 50, 100, 250, 500, 1_000, 2_500, 5_000, 10_000,
];
export function snapshot(recap: Recap, label: string): ReplaySnapshot {
  return { recap, label, stories: replaySequence };
}
export function emptyRecap(start: number, end: number): Recap {
  return {
    start,
    end,
    trackingEnabled: true,
    firstListenedAt: null,
    totalListenedMs: 0,
    totalPlays: 0,
    uniqueTracks: 0,
    uniqueArtists: 0,
    completedPlays: 0,
    skippedPlays: 0,
    discoveredTracks: 0,
    longestStreak: 0,
    topTracks: [],
    topArtists: [],
    topAlbums: [],
    topGenres: [],
    activity: [],
    hours: Array(24).fill(0),
  };
}

export function localSoundtrack(
  recap: Recap,
  tracks: ReplayTrack[],
  currentId?: number | null,
) {
  const byId = new Map(tracks.map((track) => [track.id, track]));
  const ranked = recap.topTracks.flatMap((item) =>
    item.trackId !== null && byId.has(item.trackId)
      ? [byId.get(item.trackId)!]
      : [],
  );
  const artists = recap.topArtists.flatMap((item) => {
    const match = tracks.find((track) => track.artist === item.name);
    return match ? [match] : [];
  });
  const current =
    currentId == null ? [] : byId.has(currentId) ? [byId.get(currentId)!] : [];
  return [
    ...new Map(
      [...ranked, ...artists, ...current, ...tracks.slice(0, 5)].map(
        (track) => [track.id, track],
      ),
    ).values(),
  ].slice(0, 5);
}

export function cueForStory(
  data: ReplaySnapshot,
  story: Story,
  index: number,
  tracks = data.soundtrack ?? [],
): ReplayTrack | undefined {
  if (!tracks.length) return undefined;
  if (story.id === "tracks" || story.id === "summary")
    return (
      tracks.find((track) => track.id === data.recap.topTracks[0]?.trackId) ??
      tracks[0]
    );
  if (story.id === "artists")
    return (
      tracks.find((track) => track.artist === data.recap.topArtists[0]?.name) ??
      tracks[0]
    );
  return tracks[index % tracks.length];
}

export function withLocalMetadata(recap: Recap, tracks: ReplayTrack[]): Recap {
  const byId = new Map(tracks.map((track) => [track.id, track]));
  return {
    ...recap,
    topTracks: recap.topTracks.map((item) => {
      const local = item.trackId === null ? undefined : byId.get(item.trackId);
      return local
        ? {
            ...item,
            name: local.title,
            artist: local.artist,
            artworkKey: local.artworkKey,
          }
        : item;
    }),
    topArtists: recap.topArtists.map((item) => ({
      ...item,
      artworkKey:
        tracks.find((track) => track.artist === item.name)?.artworkKey ??
        item.artworkKey,
    })),
  };
}
