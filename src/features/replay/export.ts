import type { ReplayAudio } from "./audio";
import { api } from "../../lib/api";
import { drawStory, REPLAY_LOGO_KEY } from "./render";
import type { ArtworkMap } from "./render";
import type { ReplaySnapshot, Story } from "./types";
import { withReplayTimeout } from "./loading";

export async function loadArtwork(data: ReplaySnapshot, onUpdate?: (images: ArtworkMap) => void): Promise<ArtworkMap> {
  const keys = [
    ...new Set(
      [
        ...data.recap.topTracks,
        ...data.recap.topArtists,
        ...data.recap.topAlbums,
        ...(data.soundtrack ?? []),
      ].flatMap((item) => (item.artworkKey ? [item.artworkKey] : [])),
    ),
  ];
  const images: ArtworkMap = new Map();
  const logo = new Image();
  logo.src = "/michoplay-logo.svg";
  try {
    await withReplayTimeout(logo.decode(), 1500, "Logo preparation timed out.");
    images.set(REPLAY_LOGO_KEY, logo);
    onUpdate?.(images);
  } catch {
    // The wordmark and a vector fallback remain visible if the public logo is unavailable.
  }
  await Promise.allSettled(
    keys.map(async (key) => {
      let timer = 0;
      const url = await Promise.race([
        api.artwork(key),
        new Promise<null>((resolve) => {
          timer = window.setTimeout(() => resolve(null), 5000);
        }),
      ]).finally(() => clearTimeout(timer));
      if (!url?.startsWith("data:image/")) return;
      const img = new Image();
      img.src = url;
      await withReplayTimeout(img.decode(), 2500, "Artwork preparation timed out.");
      images.set(key, img);
      onUpdate?.(images);
    }),
  );
  return images;
}
export function supportedVideoType(withAudio = false) {
  if (
    typeof MediaRecorder === "undefined" ||
    !HTMLCanvasElement.prototype.captureStream
  )
    return null;
  return (
    (withAudio
      ? [
          "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
          "video/webm;codecs=vp8,opus",
          "video/webm",
          "video/mp4",
        ]
      : [
          "video/mp4;codecs=avc1.42E01E",
          "video/webm;codecs=vp8",
          "video/webm",
          "video/mp4",
        ]
    ).find((type) => MediaRecorder.isTypeSupported(type)) ?? null
  );
}
export function exportCard(
  data: ReplaySnapshot,
  story: Story,
  images: ArtworkMap,
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1920;
  drawStory(canvas, data, story, 2_000, images, true);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("Your Replay card couldn’t be created.")),
      "image/png",
    ),
  );
}
/** Real-time portrait video with the same local excerpts and fades as story playback. */
export function exportVideo(
  data: ReplaySnapshot,
  stories: Story[],
  images: ArtworkMap,
  signal: AbortSignal,
  onProgress: (value: number) => void,
  reduce = false,
  audio?: ReplayAudio,
): Promise<Blob> {
  const mimeType = supportedVideoType(Boolean(audio));
  if (!mimeType)
    return Promise.reject(
      new Error(
        "Video export isn’t supported by this WebView. Save a summary image instead.",
      ),
    );
  if (signal.aborted)
    return Promise.reject(new DOMException("Export cancelled", "AbortError"));
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1920;
  drawStory(canvas, data, stories[0], 0, images, reduce);
  let stream: MediaStream;
  try {
    stream = canvas.captureStream(30);
  } catch {
    return Promise.reject(
      new Error("Video capture is unavailable. Save a summary image instead."),
    );
  }
  let mix: ReturnType<ReplayAudio["createMix"]> | undefined;
  try {
    if (audio) {
      mix = audio.createMix(data, stories);
      mix.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
      const firstIndex = Math.max(0, data.stories.findIndex(story => story.id === stories[0].id));
      drawStory(canvas, data, stories[0], 0, images, reduce, mix.trackFor(stories[0], firstIndex));
    }
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    return Promise.reject(error);
  }
  return new Promise((resolve, reject) => {
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: 4_000_000,
      });
    } catch {
      mix?.cleanup();
      stream.getTracks().forEach((track) => track.stop());
      reject(
        new Error("The video encoder couldn’t start. Try saving an image."),
      );
      return;
    }
    const chunks: Blob[] = [];
    let frame = 0;
    let timeout = 0;
    let settled = false;
    let lastPaint = -Infinity;
    let activeElapsed = 0;
    let started = performance.now();
    let hiddenAt = 0;
    const duration = stories.reduce((sum, story) => sum + story.duration, 0);
    function cleanup() {
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      mix?.cleanup();
      stream.getTracks().forEach((track) => track.stop());
      signal.removeEventListener("abort", abort);
      document.removeEventListener("visibilitychange", visibility);
    }
    function fail(error: Error) {
      if (settled) return;
      settled = true;
      cleanup();
      if (recorder.state !== "inactive") recorder.stop();
      reject(error);
    }
    function abort() {
      fail(new DOMException("Export cancelled", "AbortError"));
    }
    function visibility() {
      if (document.hidden) {
        if (recorder.state === "recording") recorder.pause();
        activeElapsed += performance.now() - started;
        hiddenAt = performance.now();
        cancelAnimationFrame(frame);
        clearTimeout(timeout);
        return;
      }
      if (hiddenAt) {
        started = performance.now();
        hiddenAt = 0;
        if (recorder.state === "paused") recorder.resume();
        frame = requestAnimationFrame(paint);
        timeout = window.setTimeout(
          () => fail(new Error("Video export took too long. Please try again.")),
          Math.max(1000, duration + 20_000 - activeElapsed),
        );
      }
    }
    signal.addEventListener("abort", abort, { once: true });
    document.addEventListener("visibilitychange", visibility);
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onerror = () =>
      fail(new Error("Video encoding failed. Try saving a summary image."));
    recorder.onstop = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (!chunks.length) {
        reject(new Error("The video encoder returned an empty file."));
        return;
      }
      onProgress(1);
      resolve(new Blob(chunks, { type: recorder.mimeType }));
    };
    function paint(now: number) {
      if (settled) return;
      const elapsed = Math.min(duration, activeElapsed + now - started);
      if (now - lastPaint >= 1000 / 30) {
        let time = Math.min(elapsed, duration - 1);
        let selected = stories[stories.length - 1];
        for (const story of stories) {
          selected = story;
          if (time < story.duration) break;
          time -= story.duration;
        }
        const index = Math.max(
          0,
          data.stories.findIndex((story) => story.id === selected.id),
        );
        drawStory(
          canvas,
          data,
          selected,
          time,
          images,
          reduce,
          mix?.trackFor(selected, index),
        );
        onProgress(elapsed / duration);
        lastPaint = now;
      }
      if (elapsed >= duration) {
        recorder.stop();
        return;
      }
      frame = requestAnimationFrame(paint);
    }
    try {
      recorder.start(1_000);
      mix?.start();
      frame = requestAnimationFrame(paint);
      timeout = window.setTimeout(
        () => fail(new Error("Video export took too long. Please try again.")),
        duration + 20_000,
      );
    } catch {
      fail(
        new Error(
          "Video recording couldn’t start. Save a summary image instead.",
        ),
      );
    }
  });
}
