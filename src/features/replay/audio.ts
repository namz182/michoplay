import { replayApi } from "./service";
import { cueForStory } from "./model";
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
  private activation: Promise<void>;
  private volume: number;
  private handoffFailed = false;
  private preparation?: Promise<void>;
  constructor(volume = 0.75, takePlayback?: PlaybackHandoff) {
    this.volume = Math.min(1, Math.max(0, volume));
    try {
      this.context = new AudioContext();
    } catch {
      this.context = null;
    }
    // Constructed and resumed directly in the Watch click handler, preserving user activation.
    this.activation =
      this.context?.resume().catch(() => {}) ?? Promise.resolve();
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
    await this.activation;
    await this.handoff;
    if (!this.context || this.disposed || this.handoffFailed) return;
    const queue = [...tracks];
    const worker = async () => {
      while (queue.length && !this.disposed) {
        const track = queue.shift()!;
        try {
          const base64 = await replayApi.excerpt(track.id);
          if (this.disposed) return;
          const bytes = Uint8Array.from(atob(base64), (char) =>
            char.charCodeAt(0),
          );
          const buffer = await this.context!.decodeAudioData(bytes.buffer);
          if (!this.disposed && buffer.duration > 0.05)
            this.buffers.set(track.id, buffer);
        } catch {
          /* Missing or unreadable local songs are omitted, never replaced with generated sound. */
        }
      }
    };
    await Promise.all([worker(), worker()]);
    this.tracks = tracks.filter((track) => this.buffers.has(track.id));
  }
  get available() {
    return this.tracks;
  }
  trackFor(data: ReplaySnapshot, story: Story, index: number) {
    return cueForStory(data, story, index, this.tracks);
  }
  async unlock() {
    if (this.context?.state === "suspended") await this.context.resume();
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
  play(data: ReplaySnapshot, story: Story, index: number, elapsed: number) {
    this.pause(0.18);
    if (!this.context || this.disposed || this.context.state !== "running")
      return;
    const track = this.trackFor(data, story, index),
      buffer = track && this.buffers.get(track.id);
    if (!buffer) return;
    this.voice = this.schedule(
      buffer,
      this.context.destination,
      this.context.currentTime + 0.01,
      elapsed / 1000,
      (story.duration - elapsed) / 1000,
    );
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
    const voices: Voice[] = [];
    return {
      stream: destination.stream,
      start: () => {
        let at = context.currentTime + 0.03;
        for (const story of stories) {
          const index = Math.max(
            0,
            data.stories.findIndex((item) => item.id === story.id),
          );
          const track = this.trackFor(data, story, index),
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
    window.setTimeout(() => {
      void this.context?.close().catch(() => {});
      if (this.handoff)
        void this.handoff.then((release) => release()).catch(() => {});
    }, 120);
  }
}
