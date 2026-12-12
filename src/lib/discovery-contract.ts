export type DiscoveryTrack = {
  id: string;
  name: string;
  artist: string;
  album: string;
  artwork: string;
  url?: string;
  spotify_url?: string;
  duration_ms: number;
  explicit: boolean | null;
};

export type DiscoveryResults = {
  query: string;
  total: number;
  tracks: DiscoveryTrack[];
  context_title: string | null;
};

export type ArtistSuggestion = {
  id: string;
  name: string;
  artwork: string;
};
export type Exploration = "radio" | "artist" | "album";

export function safeArtwork(value: unknown): string {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}

export function parseDiscoveryResults(value: unknown): DiscoveryResults {
  if (!value || typeof value !== "object" || !("tracks" in value) || !Array.isArray(value.tracks)) {
    throw new Error("Discovery returned an invalid response. Try again.");
  }
  const body = value as Record<string, unknown>;
  const tracks: DiscoveryTrack[] = [];
  const seen = new Set<string>();
  for (const row of value.tracks.slice(0, 50)) {
    if (!row || typeof row !== "object") continue;
    const name = typeof row.name === "string" ? row.name.trim() : "";
    const artist = typeof row.artist === "string" ? row.artist.trim() : "";
    if (!name || !artist || /^(unknown(?: artist)?|n\/a|none|null|-)$/i.test(artist)) continue;
    const id = typeof row.id === "string" && /^[A-Za-z0-9]{22}$/.test(row.id) ? row.id : "";
    const key = id || `${name}\0${artist}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const spotifyCandidate = typeof row.spotify_url === "string" ? row.spotify_url : typeof row.url === "string" ? row.url : "";
    let spotifyUrl = "";
    try {
      const parsed = new URL(spotifyCandidate);
      if (parsed.protocol === "https:" && parsed.hostname === "open.spotify.com" && /^\/track\/[A-Za-z0-9]{22}/.test(parsed.pathname)) spotifyUrl = parsed.href;
    } catch { /* absent or invalid external track link */ }
    if (!spotifyUrl && id) spotifyUrl = `https://open.spotify.com/track/${id}`;
    tracks.push({ id, name, artist,
      album: typeof row.album === "string" ? row.album : "",
      artwork: safeArtwork(row.artwork),
      url: spotifyUrl,
      spotify_url: spotifyUrl,
      duration_ms: typeof row.duration_ms === "number" && Number.isFinite(row.duration_ms) && row.duration_ms > 0 ? row.duration_ms : 0,
      explicit: typeof row.explicit === "boolean" ? row.explicit : null,
    });
  }
  return { query: typeof body.query === "string" ? body.query : "", total: tracks.length,
    context_title: typeof body.context_title === "string" ? body.context_title : null, tracks };
}

export function parseArtistSuggestions(value: unknown): ArtistSuggestion[] {
  if (!value || typeof value !== "object" || !("artists" in value) || !Array.isArray(value.artists)) {
    throw new Error("Discovery returned invalid artist suggestions. Try again.");
  }
  const suggestions: ArtistSuggestion[] = [];
  const seen = new Set<string>();
  for (const row of value.artists.slice(0, 20)) {
    if (!row || typeof row !== "object") continue;
    const name = typeof row.name === "string" ? row.name.trim() : "";
    const id = typeof row.id === "string" && /^[A-Za-z0-9]{22}$/.test(row.id) ? row.id : "";
    const key = name.toLocaleLowerCase();
    if (!id || !name || /^(unknown(?: artist)?|n\/a|none|null|-)$/i.test(name) || seen.has(id) || seen.has(key)) continue;
    seen.add(id);
    seen.add(key);
    suggestions.push({ id, name, artwork: safeArtwork(row.artwork) });
  }
  return suggestions;
}

export function discoveryError(status: number, code: unknown, retryAfter: string | null): string {
  if (code === "radio_unavailable") return "Radio is unavailable for this song. Try another song.";
  if (status === 404) return "This song is no longer available. Search for it again.";
  if (status === 429 || code === "provider_cooldown") {
    const seconds = Number(retryAfter);
    return seconds > 0 && Number.isFinite(seconds) && seconds <= 3600
      ? `Discovery is busy. Try again in ${Math.ceil(seconds)} seconds.`
      : "Discovery is busy. Try again shortly.";
  }
  if (status === 504) return "Discovery took too long to respond. Try again.";
  if (status === 400 || status === 422) return "Check your search and try again.";
  return "Discovery is unavailable right now. Try again shortly.";
}
