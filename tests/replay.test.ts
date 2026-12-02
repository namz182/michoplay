import assert from "node:assert/strict";
import {
  availableStories,
  dateRange,
  emptyRecap,
  localDate,
  personality,
  snapshot,
  localSoundtrack,
  withLocalMetadata,
  cueForStory,
} from "../src/features/replay/model.ts";
const now = new Date(2026, 11, 2, 20, 30);
const week = dateRange("week", "", "", now)!;
assert.equal(localDate(new Date(week.start)), "2026-11-30");
assert.equal(new Date(week.start).getHours(), 0);
assert.equal(dateRange("custom", "2026-02-30", "2026-03-05", now), null);
assert.equal(dateRange("custom", "2026-12-03", "2026-12-05", now), null);
assert.equal(dateRange("custom", "2026-12-02", "2026-12-01", now), null);
const day = dateRange("custom", "2026-11-01", "2026-11-01", now)!;
assert.equal(localDate(new Date(day.end)), "2026-11-02");
assert.equal(dateRange("all", "", "", now)!.start, 0);
assert.equal(
  dateRange("year", "", "", now)!.start,
  new Date(2026, 0, 1).getTime(),
);
const empty = emptyRecap(0, 1);
assert.deepEqual(
  availableStories(empty).map((s) => s.id),
  ["intro", "minutes", "summary"],
);
const rich = {
  ...empty,
  totalPlays: 100,
  uniqueTracks: 90,
  totalListenedMs: 1_000_000,
  topGenres: [
    {
      trackId: null,
      name: "Jazz",
      artist: "",
      artworkKey: null,
      plays: 100,
      listenedMs: 1_000_000,
    },
  ],
};
assert.equal(availableStories(rich).length, 9);
assert.equal(personality(rich).name, "The explorer");
assert.equal(
  personality({
    ...rich,
    hours: rich.hours.map((_, i) => (i === 23 ? 900_000 : 0)),
  }).name,
  "The night owl",
);
const captured = snapshot(rich, "This year");
assert.equal(captured.label, "This year");
assert.equal(captured.stories.length, 9);
console.log(
  "Replay date ranges, story unlocks, and personality checks passed.",
);

const localTracks = [
  {
    id: 42,
    title: "Current local title",
    artist: "Local artist",
    artworkKey: "local-cover",
    durationMs: 180000,
  },
  {
    id: 7,
    title: "Another song",
    artist: "Other artist",
    artworkKey: null,
    durationMs: 60000,
  },
];
const localRecap = {
  ...rich,
  topTracks: [
    {
      trackId: 42,
      name: "Old title",
      artist: "Old artist",
      artworkKey: "old-cover",
      plays: 25,
      listenedMs: 900000,
    },
  ],
  topArtists: [],
};
const hydrated = withLocalMetadata(localRecap, localTracks);
assert.equal(hydrated.topTracks[0].name, "Current local title");
assert.equal(hydrated.topTracks[0].artworkKey, "local-cover");
assert.equal(localRecap.topTracks[0].name, "Old title");
const soundtrack = localSoundtrack(localRecap, localTracks, 7);
assert.deepEqual(
  soundtrack.map((track) => track.id),
  [42, 7],
);
const movie = { ...snapshot(hydrated, "This year"), soundtrack };
assert.equal(
  cueForStory(
    movie,
    movie.stories.find((story) => story.id === "tracks")!,
    2,
  )?.id,
  42,
);
assert.deepEqual(
  localSoundtrack(
    { ...empty, topTracks: [{ ...localRecap.topTracks[0], trackId: 999 }] },
    localTracks,
  ).map((track) => track.id),
  [42, 7],
);
console.log("Replay local metadata and soundtrack selection checks passed.");
