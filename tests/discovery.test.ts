import test from "node:test";
import assert from "node:assert/strict";
import { discoveryError, parseArtistSuggestions, parseDiscoveryResults } from "../src/lib/discovery-contract.ts";
import { createLibraryMatcher, matchesLibrary, matchYoutubeSong } from "../src/lib/catalogue-downloads.ts";
import type { Track, YoutubeSearchResult } from "../src/lib/api";

test("catalogue responses reject unusable metadata and unsafe artwork", () => {
  const parsed = parseDiscoveryResults({ tracks: [
    { id: "0123456789ABCDEFGHIJKL", name: "Song", artist: "Artist", artwork: "javascript:alert(1)", duration_ms: -1 },
    { id: "0123456789ABCDEFGHIJKL", name: "Duplicate", artist: "Artist" },
    { name: "Missing", artist: "Unknown Artist" },
    { name: " ", artist: "Artist" },
    { name: "Another", artist: "Singer", artwork: "https://i.scdn.co/image/cover" },
  ] });
  assert.equal(parsed.total, 2);
  assert.equal(parsed.tracks[0].artwork, "");
  assert.equal(parsed.tracks[0].duration_ms, 0);
  assert.equal(parsed.tracks[1].explicit, null);
  assert.match(parsed.tracks[1].artwork, /^https:/);
  assert.throws(() => parseDiscoveryResults({ tracks: null }), /invalid response/);
  assert.deepEqual(parseDiscoveryResults({ tracks: [] }).tracks, []);
});

test("unavailable radio and provider throttling have useful safe errors", () => {
  assert.match(discoveryError(503, "radio_unavailable", null), /another song/);
  assert.match(discoveryError(429, "provider_throttled", "30"), /30 seconds/);
  assert.match(discoveryError(504, null, null), /too long/);
  assert.equal(discoveryError(502, "secret upstream message", null).includes("secret"), false);
});

test("artist suggestions require a real ID and keep only safe API artwork", () => {
  const artists = parseArtistSuggestions({ artists: [
    { id: "0123456789ABCDEFGHIJKL", name: "Local favorite", artwork: "https://images.example/artist" },
    { id: "0123456789ABCDEFGHIJKL", name: "Duplicate", artwork: "https://images.example/other" },
    { id: "not-an-id", name: "Unknown artist", artwork: "https://images.example/unknown" },
    { id: "ABCDEFGHIJKL0123456789", name: "Another", artwork: "javascript:alert(1)" },
  ] });
  assert.deepEqual(artists, [
    { id: "0123456789ABCDEFGHIJKL", name: "Local favorite", artwork: "https://images.example/artist" },
    { id: "ABCDEFGHIJKL0123456789", name: "Another", artwork: "" },
  ]);
  assert.throws(() => parseArtistSuggestions({ artists: null }), /invalid artist suggestions/);
});

test("download matching keeps confidence and duration checks shared with Spotify", () => {
  const song = { title: "Bitter Truth", artist: "Yo Maps", durationSeconds: 200 };
  const candidate = (title: string, artist: string, durationSeconds: number): YoutubeSearchResult => ({
    id: "abcdefghijk", title, artist, durationSeconds, url: "https://www.youtube.com/watch?v=abcdefghijk",
    thumbnail: null, isPlaylist: false, hasLyrics: false,
  });
  const wanted = candidate("Yo Maps - Bitter Truth (Official Audio)", "Yo Maps", 201);
  assert.equal(matchYoutubeSong(song, [candidate("Bitter Truth", "Other singer", 200), wanted]), wanted);
  assert.equal(matchYoutubeSong(song, [candidate("Yo Maps - Bitter Truth", "Yo Maps", 900)]), undefined);
  assert.equal(matchYoutubeSong(song, [{ ...wanted, isPlaylist: true }]), undefined);
});

test("indexed library matching preserves metadata normalization and artist identity", () => {
  const library = [
    { title: "Café Love", artist: "Singer One" },
    { title: "Bitter Truth", artist: "Yo Maps" },
    { title: "Same title", artist: "Artist A" },
    { title: "Same title", artist: "Artist B" },
  ] as Track[];
  const indexed = createLibraryMatcher(library);
  for (const song of [
    { title: "Cafe Love", artist: "Singer One" },
    { title: "BITTER TRUTH", artist: "yo maps" },
    { title: "Bitter Truth", artist: "Other Artist" },
    { title: "Same title", artist: "Artist B" },
    { title: "Same title", artist: "" },
    { title: "Missing song", artist: "Singer One" },
    { title: "", artist: "Yo Maps" },
  ]) assert.equal(indexed(song), matchesLibrary(song, library), JSON.stringify(song));
  assert.equal(indexed({ title: "Same title", artist: "Artist C" }), false);
  const updated = createLibraryMatcher([...library, { title: "New song", artist: "Singer" } as Track]);
  assert.equal(indexed({ title: "New song", artist: "Singer" }), false);
  assert.equal(updated({ title: "New song", artist: "Singer" }), true);
});
