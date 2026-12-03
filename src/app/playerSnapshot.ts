import type { PlayerSnapshot } from "../lib/api";

/** Native polling recreates arrays, even when playback and the queue did not change. */
export function samePlayerSnapshot(previous: PlayerSnapshot, next: PlayerSnapshot): boolean {
  for (const key of Object.keys(next) as (keyof PlayerSnapshot)[]) {
    const before = previous[key], after = next[key];
    if (Array.isArray(before) && Array.isArray(after)) {
      if (before.length !== after.length || before.some((value, i) => value !== after[i])) return false;
    } else if (before !== after) return false;
  }
  return true;
}
