import { isTauri } from "@tauri-apps/api/core";
import { invoke } from "../../lib/api";
import { emptyRecap } from "./model";
import type { Recap } from "./types";
import { withReplayTimeout } from "./loading";
export const replayApi = {
  get: (start: number, end: number) =>
    isTauri()
      ? withReplayTimeout(invoke<Recap>("replay_get", { start, end }), 8000, "Your listening history is taking too long to load. Try again.")
      : Promise.resolve(emptyRecap(start, end)),
  setTracking: (enabled: boolean) =>
    invoke<void>("replay_set_tracking", { enabled }),
  clear: () => invoke<void>("replay_clear"),
  excerpt: (trackId: number) =>
    invoke<string>("replay_audio_excerpt", { trackId, excerptMs: 10_000 }),
};
export async function saveReplay(blob: Blob, extension: string) {
  const name = `MichoPlay-Replay-${Date.now()}.${extension}`;
  if (isTauri()) {
    const dataBase64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result);
        // MediaRecorder MIME types may include comma-separated codecs before
        // the actual data URL separator, so split at the final comma.
        const separator = dataUrl.lastIndexOf(",");
        if (separator < 0) {
          reject(new Error("Replay could not be prepared."));
          return;
        }
        resolve(dataUrl.slice(separator + 1));
      };
      reader.onerror = () => reject(new Error("Replay could not be prepared."));
      reader.readAsDataURL(blob);
    });
    return invoke<boolean>("replay_save_export", {
      export: { name, mime: blob.type.split(";")[0], dataBase64 },
    });
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
