import assert from "node:assert/strict";
import { samePlayerSnapshot } from "../src/app/playerSnapshot.ts";
import type { PlayerSnapshot } from "../src/lib/api.ts";
const state: PlayerSnapshot = { currentTrackId: 1, isPlaying: true, positionMs: 1000, durationMs: 9000, volume: .75, shuffle: false, repeatMode: "off", queue: [1, 2], priorityQueue: [3], autoplay: true, sleepTimerRemainingMs: null, sleepTimerAtTrackEnd: false, equalizerBands: [0, 0, 0, 0, 0, 0], equalizerEnabled: false };
assert.equal(samePlayerSnapshot(state, structuredClone(state)), true);
for (const update of [{ positionMs: 1400 }, { isPlaying: false }, { volume: .5 }, { queue: [2, 1] }, { priorityQueue: [] }, { equalizerBands: [1, 0, 0, 0, 0, 0] }, { sleepTimerRemainingMs: 3000 }, { shuffle: true }, { repeatMode: "one" as const }])
  assert.equal(samePlayerSnapshot(state, { ...state, ...update }), false);
assert.deepEqual(state.queue, [1, 2]);
console.log("Player polling ignores identical snapshots and preserves playback, queue, timer, and EQ changes.");
