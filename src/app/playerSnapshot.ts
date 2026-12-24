import type { PlayerSnapshot } from "../lib/api";

/**
 * Native polling recreates arrays, even when playback and the queue did not change.
 * `visualizerBands` is ignored because nothing renders it any more; its 32 floats jitter
 * on every poll and would otherwise force a re-render of the whole app each tick.
 */
export function samePlayerSnapshot(previous: PlayerSnapshot, next: PlayerSnapshot): boolean {
  for (const key of Object.keys(next) as (keyof PlayerSnapshot)[]) {
    if (key === "visualizerBands") continue;
    const before = previous[key], after = next[key];
    if (Array.isArray(before) && Array.isArray(after)) {
      if (before.length !== after.length || before.some((value, i) => value !== after[i])) return false;
    } else if (before !== after) return false;
  }
  return true;
}
