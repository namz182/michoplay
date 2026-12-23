import { replayApi } from "./service";
import { cueForStory } from "./model";
import { decodeReplayPcm } from "./pcm";
import { withReplayTimeout } from "./loading";
import type { ReplaySnapshot, ReplayTrack, Story } from "./types";

type Voice = { source: AudioBufferSourceNode; gain: GainNode };
export type PlaybackHandoff = () => Promise<() => Promise<void>>;
/** One graph for local preview excerpts, smooth scene fades, and the exported soundtrack. */
export class ReplayAudio {
  readonly context: AudioContext | null;
  readonly buffers = new Map<number, AudioBuffer>();
  private tracks: ReplayTrack[] = [];
  private voice?: Voice;
  private disposed = false;
  private handoff?: Promise<() => Promise<void>>;
  handoffFailed = false;
  private volume: number;
  private preparation?: Promise<void>;
  failure: string | null = null;
  private listeners = new Set<() => void>();
  status = "Preparing your local music";
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  private publish() { this.listeners.forEach(listener => listener()); }

  constructor(volume = 0.75, takePlayback?: PlaybackHandoff) {
    this.volume = Math.min(1, Math.max(0, volume));
    try {
      this.context = new AudioContext();
    } catch {
      this.context = null;
    }
    // Constructed and resumed directly in the Watch click handler, preserving user activation.
    void (
      this.context?.resume().catch((error: unknown) => {
        this.failure =
          error instanceof Error
            ? error.message
            : "Replay audio could not start in this WebView.";
      }) ?? Promise.resolve());
    if (takePlayback)
      this.handoff = takePlayback().catch(() => {
        this.handoffFailed = true;
        return async () => {};
      });
  }
  prepare(tracks: ReplayTrack[]) {
    return (this.preparation ??= this.load(tracks));
  }
  private async load(tracks: ReplayTrack[]) {
    const deadline = Date.now() + 90_000;
    // The main player and any individual file must not hold the loading screen open.
    try {
      await withReplayTimeout<unknown>(this.handoff ?? Promise.resolve(), 2000, "The main player did not respond in time.");
    } catch { this.handoffFailed = true; }
    if (this.disposed) return;
    if (!this.context) {
      this.failure = "Replay audio is not supported in this WebView.";
      return;
    }
    const queue = [...tracks];
    this.status = "Preparing your local music";
    this.publish();
    const worker = async () => {
      while (queue.length && !this.disposed) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          if (!this.tracks.length) this.failure = "Your music is taking longer than expected. Try Replay again.";
          break;
        }
        const track = queue.shift()!;
        try {
          const base64 = await withReplayTimeout(replayApi.excerpt(track.id), Math.min(30_000, remaining), "This song took too long to prepare.");
          if (this.disposed) return;
          const binary = atob(base64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          const buffer = decodeReplayPcm(this.context!, bytes.buffer);
          if (!this.disposed && buffer.duration > 0.05) {
            this.buffers.set(track.id, buffer);
            this.failure = null;
            this.tracks = tracks.filter(item => this.buffers.has(item.id));
            this.status = "Your music is ready";
            this.publish();
          }
        } catch (error) {
          if (!this.failure) {
            this.failure =
              error instanceof Error
                ? error.message
                : typeof error === "string"
                  ? error
                  : `Could not prepare “${track.title}”.`;
          }
        }
      }
    };
    // Keep IPC and PCM allocation bounded on mobile.
    await worker();
    void this.unlock().catch(() => {});
    this.tracks = tracks.filter((track) => this.buffers.has(track.id));
    this.publish();
  }
  get available() {
    return this.tracks;
  }
  trackFor(data: ReplaySnapshot, story: Story, index: number) {
    return cueForStory(data, story, index, this.tracks);
  }
  async unlock() {
    if (this.context?.state === "suspended") await this.context.resume();
    if (this.context?.state === "running" && this.tracks.length) this.failure = null;
  }
  private schedule(
    buffer: AudioBuffer,
    destination: AudioNode,
    at: number,
    offset: number,
    duration: number,
    fade = 0.55,
  ): Voice | undefined {
    if (!this.context || duration <= 0.02 || offset >= buffer.duration) return;
    const length = Math.min(duration, buffer.duration - offset),
      ramp = Math.min(fade, length / 3);
    const source = this.context.createBufferSource(),
      gain = this.context.createGain();
    source.buffer = buffer;
    source.connect(gain);
    gain.connect(destination);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(this.volume, at + ramp);
    gain.gain.setValueAtTime(this.volume, at + length - ramp);
    gain.gain.linearRampToValueAtTime(0, at + length);
    source.start(at, offset, length);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    return { source, gain };
  }
  play(data: ReplaySnapshot, story: Story, index: number, elapsed: number, cue?: ReplayTrack) {
    this.pause(0.18);
    if (!this.context || this.disposed || this.context.state !== "running")
      return;
    const track = cue ?? this.trackFor(data, story, index),
      buffer = track && this.buffers.get(track.id);
    if (!buffer) return;
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    const at = this.context.currentTime + 0.01;
    source.buffer = buffer;
    source.loop = true;
    source.connect(gain);
    gain.connect(this.context.destination);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(this.volume, at + 0.55);
    source.start(at, (elapsed / 1000) % buffer.duration);
    source.onended = () => { source.disconnect(); gain.disconnect(); };
    this.voice = { source, gain };
  }
  pause(fade = 0.08) {
    if (!this.voice || !this.context) return;
    const { source, gain } = this.voice;
    this.voice = undefined;
    const now = this.context.currentTime;
    if (typeof gain.gain.cancelAndHoldAtTime === "function")
      gain.gain.cancelAndHoldAtTime(now);
    else {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
    }
    gain.gain.linearRampToValueAtTime(0, now + fade);
    try {
      source.stop(now + fade + 0.005);
    } catch {
      /* Already ended. */
    }
  }
  createMix(data: ReplaySnapshot, stories: Story[]) {
    const context = this.context;
    if (!context || !this.tracks.length || context.state !== "running")
      throw new Error(
        "No playable local audio is ready. Turn off Include music to export without sound, or try another song.",
      );
    const destination = context.createMediaStreamDestination();
    const tracks = [...this.tracks];
    const trackFor = (story: Story, index: number) => cueForStory(data, story, index, tracks);
    const voices: Voice[] = [];
    return {
      stream: destination.stream,
      trackFor,
      start: () => {
        let at = context.currentTime + 0.03;
        for (const story of stories) {
          const index = Math.max(
            0,
            data.stories.findIndex((item) => item.id === story.id),
          );
          const track = trackFor(story, index),
            buffer = track && this.buffers.get(track.id);
          if (buffer) {
            const voice = this.schedule(
              buffer,
              destination,
              at,
              0,
              story.duration / 1000,
            );
            if (voice) voices.push(voice);
          }
          at += story.duration / 1000;
        }
      },
      cleanup: () => {
        for (const { source, gain } of voices) {
          try {
            source.stop();
          } catch {}
          source.disconnect();
          gain.disconnect();
        }
        destination.disconnect();
        destination.stream.getTracks().forEach((track) => track.stop());
      },
    };
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.pause();
    this.buffers.clear();
    this.listeners.clear();
    window.setTimeout(() => {
      void this.context?.close().catch(() => {});
      if (this.handoff)
        void this.handoff.then((release) => release()).catch(() => {});
    }, 120);
  }
}
