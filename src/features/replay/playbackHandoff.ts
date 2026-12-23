import { isTauri } from "@tauri-apps/api/core";
import { api } from "../../lib/api";

// Serialize quick open/close/reopen so the main player never resumes over a newer Replay.
let tail = Promise.resolve();
let leases = 0;
let previous: { trackId: number | null; playing: boolean } | null = null;
function serialize<T>(work: () => Promise<T>): Promise<T> {
  const result = tail.then(work, work);
  tail = result.then(
    () => {},
    () => {},
  );
  return result;
}
export function takeReplayPlayback(): Promise<() => Promise<void>> {
  if (!isTauri()) return Promise.resolve(async () => {});
  return serialize(async () => {
    if (leases === 0) {
      const state = await api.state();
      previous = { trackId: state.currentTrackId, playing: state.isPlaying };
      if (state.isPlaying) await api.setPlaying(false);
    }
    leases++;
    let released = false;
    return () =>
      serialize(async () => {
        if (released) return;
        released = true;
        leases--;
        if (leases !== 0) return;
        const saved = previous;
        previous = null;
        if (saved?.playing) {
          const state = await api.state();
          if (!state.isPlaying && state.currentTrackId === saved.trackId)
            await api.setPlaying(true);
        }
      });
  });
}
