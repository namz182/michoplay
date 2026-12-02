export type Ranked = {
  trackId: number | null;
  name: string;
  artist: string;
  artworkKey: string | null;
  plays: number;
  listenedMs: number;
};
export type Recap = {
  start: number;
  end: number;
  trackingEnabled: boolean;
  firstListenedAt: number | null;
  totalListenedMs: number;
  totalPlays: number;
  uniqueTracks: number;
  uniqueArtists: number;
  completedPlays: number;
  skippedPlays: number;
  discoveredTracks: number;
  longestStreak: number;
  topTracks: Ranked[];
  topArtists: Ranked[];
  topAlbums: Ranked[];
  topGenres: Ranked[];
  activity: { day: string; listenedMs: number }[];
  hours: number[];
};
export type Period = "week" | "month" | "year" | "all" | "custom";
export type StoryId =
  | "intro"
  | "minutes"
  | "tracks"
  | "artists"
  | "genres"
  | "habits"
  | "personality"
  | "milestones"
  | "summary";
export type Story = {
  id: StoryId;
  title: string;
  subtitle: string;
  minPlays: number;
  duration: number;
};
export type ReplaySnapshot = {
  recap: Recap;
  label: string;
  stories: Story[];
  initialStory?: StoryId;
  soundtrack?: ReplayTrack[];
};

export type ReplayTrack = {
  id: number;
  title: string;
  artist: string;
  artworkKey: string | null;
  durationMs: number;
};
