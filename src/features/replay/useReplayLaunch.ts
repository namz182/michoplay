import { useCallback, useEffect, useRef, useState } from "react";
import { ReplayAudio } from "./audio";
import { takeReplayPlayback } from "./playbackHandoff";
import { dateRange, localSoundtrack, snapshot, withLocalMetadata } from "./model";
import { replayApi } from "./service";
import type { ReplaySnapshot, ReplayTrack, StoryId } from "./types";

type Launch = { data: ReplaySnapshot; audio: ReplayAudio; initialStory: StoryId };
/** Own the click-created audio context until the story player takes over. */
export function useReplayLaunch(tracks: ReplayTrack[], currentTrackId: number | null) {
  const [launch, setLaunch] = useState<Launch | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<{ audio: ReplayAudio; cancelled: boolean } | null>(null);
  const cleanup = useRef(0);
  const trigger = useRef<HTMLElement | null>(null);
  useEffect(() => {
    clearTimeout(cleanup.current);
    return () => {
      cleanup.current = window.setTimeout(() => {
        if (request.current) {
          request.current.cancelled = true;
          request.current.audio.dispose();
        }
      }, 0);
    };
  }, []);
  const close = useCallback(() => {
    if (request.current) {
      request.current.cancelled = true;
      request.current.audio.dispose();
      request.current = null;
    }
    setLaunch(null); setPending(false);
    const button = trigger.current;
    requestAnimationFrame(() => { if (button?.isConnected) button.focus({ preventScroll: true }); });
  }, []);
  const open = useCallback(async (initialStory: StoryId) => {
    if (request.current) return;
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Resume inside the card click, before awaiting native history, for mobile activation.
    const active = { audio: new ReplayAudio(.75, takeReplayPlayback), cancelled: false };
    request.current = active; setPending(true); setError("");
    try {
      const range = dateRange("all", "", "")!;
      const recap = withLocalMetadata(await replayApi.get(range.start, range.end), tracks);
      if (active.cancelled) return;
      const data = { ...snapshot(recap, "All your listening"), soundtrack: localSoundtrack(recap, tracks, currentTrackId) };
      setLaunch({ data, audio: active.audio, initialStory });
    } catch (failure) {
      active.audio.dispose();
      if (!active.cancelled) {
        request.current = null;
        setError(failure instanceof Error ? failure.message : typeof failure === "string" ? failure : "Your Replay couldn’t open. Try again.");
      }
    } finally {
      if (!active.cancelled) setPending(false);
    }
  }, [tracks, currentTrackId]);
  return { launch, pending, error, open, close };
}
