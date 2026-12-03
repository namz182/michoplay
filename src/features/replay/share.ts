import { invoke, isTauri } from "@tauri-apps/api/core";
import { michoplayWebsiteUrl } from "../../lib/app-links";
import { drawStory, REPLAY_LOGO_KEY, storyDescription } from "./render";
import type { ArtworkMap } from "./render";
import type { ReplaySnapshot, ReplayTrack, Story } from "./types";
import { withReplayTimeout } from "./loading";

export { michoplayWebsiteUrl };
export function replayShareText(data: ReplaySnapshot, story: Story) {
  return `My MichoPlay Replay — ${story.title}\n${storyDescription(story, data)}`;
}
/** Current-page artwork with a permanent, readable app identity and website footer. */
export async function createReplayShareImage(data: ReplaySnapshot, story: Story, sourceImages: ArtworkMap, cue?: ReplayTrack): Promise<Blob> {
  const images = new Map(sourceImages);
  if (!images.has(REPLAY_LOGO_KEY)) {
    const logo = new Image(); logo.src = "/michoplay-logo.svg";
    await withReplayTimeout(logo.decode(), 2000, "The MichoPlay logo couldn’t load. Please try again.");
    images.set(REPLAY_LOGO_KEY, logo);
  }
  const scene = document.createElement("canvas"); scene.width = 1080; scene.height = 1920;
  drawStory(scene, data, story, 2000, images, true, cue);
  const canvas = document.createElement("canvas"); canvas.width = 1080; canvas.height = 1920;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Your share image couldn’t be created.");
  c.fillStyle = "#101112"; c.fillRect(0, 0, 1080, 1920);
  c.drawImage(scene, 54, 0, 972, 1728);
  c.strokeStyle = "#f5eee833"; c.lineWidth = 2;
  c.beginPath(); c.moveTo(56, 1750); c.lineTo(1024, 1750); c.stroke();
  c.drawImage(images.get(REPLAY_LOGO_KEY)!, 56, 1785, 84, 84);
  c.fillStyle = "#f5eee8"; c.font = '800 42px Manrope, system-ui, sans-serif'; c.fillText("MichoPlay", 166, 1838);
  c.fillStyle = "#d8eee4"; c.font = '650 28px Manrope, system-ui, sans-serif';
  c.textAlign = "right";
  c.fillText(michoplayWebsiteUrl, 1024, 1838, 700);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Your share image couldn’t be created.")), "image/png"));
}
export function canShareReplayImage(file: File) {
  return (isTauri() && /android/i.test(navigator.userAgent)) || Boolean(navigator.canShare?.({ files: [file] }));
}
export async function shareReplayImage(file: File, text: string) {
  if (isTauri() && /android/i.test(navigator.userAgent)) {
    const dataBase64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = () => reject(new Error("The share image couldn’t be read.")); reader.readAsDataURL(file);
    });
    await invoke("media_share_replay_image", { dataBase64, title: "MichoPlay Replay", text });
    return "Share menu opened.";
  }
  if (navigator.canShare?.({ files: [file] }) && navigator.share) {
    await navigator.share({ files: [file], title: "MichoPlay Replay", text, url: michoplayWebsiteUrl });
    return "Share menu opened.";
  }
  throw new Error("Image sharing is unavailable here. Save the image and copy the app link instead.");
}
