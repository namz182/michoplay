import {
  cueForStory,
  favoriteHour,
  milestones,
  minutes,
  number,
  personality,
} from "./model";
import type { ReplaySnapshot, ReplayTrack, Story, StoryId } from "./types";
export type ArtworkMap = Map<string, HTMLImageElement>;
export const REPLAY_LOGO_KEY = "__michoplay-replay-brand-logo";
export const palette = {
  ink: "#09090b",
  cream: "#f5eee8",
  blush: "#f5c6be",
  mint: "#d8eee4",
};
const accents: Record<StoryId, string> = {
  intro: palette.blush,
  minutes: palette.blush,
  tracks: palette.mint,
  artists: palette.mint,
  genres: palette.mint,
  habits: palette.blush,
  personality: palette.blush,
  milestones: palette.blush,
  summary: palette.mint,
};
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const ease = (n: number) => 1 - Math.pow(1 - clamp(n), 4);
function font(c: CanvasRenderingContext2D, size: number, weight = 800) {
  c.font = `${weight} ${size}px Manrope, "Avenir Next", system-ui, sans-serif`;
}
function text(
  c: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  size: number,
  color = palette.cream,
  weight = 800,
  max = 452,
) {
  font(c, size, weight);
  while (size > 12 && c.measureText(value).width > max) font(c, --size, weight);
  c.fillStyle = color;
  c.fillText(value, x, y);
}
function lines(c: CanvasRenderingContext2D, value: string, width: number) {
  const out: string[] = [];
  let line = "";
  for (const word of value.trim().split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word;
    if (c.measureText(candidate).width <= width) {
      line = candidate;
      continue;
    }
    if (line) out.push(line);
    line = "";
    for (const char of Array.from(word)) {
      if (line && c.measureText(line + char).width > width) {
        out.push(line);
        line = "";
      }
      line += char;
    }
  }
  if (line) out.push(line);
  return out;
}
function block(
  c: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  size: number,
  color = palette.cream,
  width = 452,
  maxLines = 3,
  weight = 800,
) {
  let rows: string[] = [];
  while (size >= 15) {
    font(c, size, weight);
    rows = lines(c, value, width);
    if (rows.length <= maxLines || size === 15) break;
    size--;
  }
  c.fillStyle = color;
  rows.slice(0, maxLines).forEach((line, i) => {
    c.fillText(
      i === maxLines - 1 && rows.length > maxLines
        ? line.slice(0, -1) + "…"
        : line,
      x,
      y + i * size * 1.15,
    );
  });
  return Math.min(rows.length, maxLines) * size * 1.15;
}
function flower(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  petals: number,
  rotation: number,
  color: string,
  outline = false,
) {
  c.save();
  c.translate(x, y);
  c.rotate(rotation);
  c.beginPath();
  for (let i = 0; i <= 192; i++) {
    const a = (i / 192) * Math.PI * 2,
      rad = r * (0.76 + 0.24 * Math.cos(a * petals));
    if (i === 0) c.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
    else c.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  c.closePath();
  c.fillStyle = color;
  c.strokeStyle = color;
  c.lineWidth = 2;
  if (outline) c.stroke();
  else c.fill();
  c.restore();
}
function art(
  c: CanvasRenderingContext2D,
  images: ArtworkMap,
  key: string | null,
  x: number,
  y: number,
  size: number,
  round = false,
) {
  c.save();
  c.beginPath();
  c.roundRect(x, y, size, size, round ? size / 2 : 18);
  c.clip();
  const image = key ? images.get(key) : undefined;
  if (image) {
    const scale = Math.max(size / image.width, size / image.height);
    c.drawImage(
      image,
      x + (size - image.width * scale) / 2,
      y + (size - image.height * scale) / 2,
      image.width * scale,
      image.height * scale,
    );
  } else {
    const gradient = c.createLinearGradient(x, y, x + size, y + size);
    gradient.addColorStop(0, "#f5c6be");
    gradient.addColorStop(0.55, "#f5eee8");
    gradient.addColorStop(1, "#d8eee4");
    c.fillStyle = gradient;
    c.fillRect(x, y, size, size);
    c.strokeStyle = "#ffffff66";
    c.lineWidth = Math.max(1, size * 0.01);
    for (let i = 1; i <= 4; i++) {
      c.beginPath();
      c.arc(x + size / 2, y + size / 2, size * 0.09 * i, 0, Math.PI * 2);
      c.stroke();
    }
    c.fillStyle = palette.mint;
    c.beginPath();
    c.arc(x + size / 2, y + size / 2, size * 0.035, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}
function glow(c: CanvasRenderingContext2D, time: number, accent: string) {
  c.fillStyle = palette.ink;
  c.fillRect(0, 0, 540, 960);
  const haze = c.createRadialGradient(430, 250, 0, 430, 250, 540);
  haze.addColorStop(0, accent + "25");
  haze.addColorStop(0.5, "#f5c6be18");
  haze.addColorStop(1, "#09090b00");
  c.fillStyle = haze;
  c.fillRect(0, 0, 540, 960);
  c.save();
  c.globalCompositeOperation = "screen";
  for (let side = 0; side < 2; side++) {
    c.save();
    c.translate(270, side ? 1000 : -80);
    c.rotate(-0.3 + Math.sin(time * 0.16 + side) * 0.1);
    const colors = [palette.blush, palette.mint, palette.cream];
    for (let i = 0; i < 9; i++) {
      c.beginPath();
      c.ellipse(
        Math.sin(time * 0.2) * 40,
        0,
        270 + i * 22,
        78 + i * 17,
        0,
        0,
        Math.PI * 2,
      );
      c.strokeStyle = colors[(i + side) % 4];
      c.lineWidth = i % 3 === 0 ? 7 : 3;
      c.globalAlpha = 0.3 + (i % 3) * 0.18;
      c.shadowBlur = 18;
      c.shadowColor = colors[(i + side) % 4];
      c.stroke();
    }
    c.restore();
  }
  c.restore();
}
function gradientNumber(
  c: CanvasRenderingContext2D,
  value: string,
  y: number,
  size: number,
  accent: string,
) {
  const gradient = c.createLinearGradient(42, y - size, 440, y + 20);
  gradient.addColorStop(0, palette.cream);
  gradient.addColorStop(0.5, accent);
  gradient.addColorStop(1, palette.mint);
  font(c, size, 900);
  while (size > 38 && c.measureText(value).width > 456) font(c, --size, 900);
  c.fillStyle = gradient;
  c.fillText(value, 42, y);
}
function nowPlaying(
  c: CanvasRenderingContext2D,
  cue: ReplayTrack | undefined,
  images: ArtworkMap,
  time: number,
) {
  if (!cue) return;
  c.save();
  const gradient = c.createLinearGradient(0, 780, 0, 960);
  gradient.addColorStop(0, "#09090b00");
  gradient.addColorStop(0.3, "#09090bd9");
  gradient.addColorStop(1, "#09090b");
  c.fillStyle = gradient;
  c.fillRect(0, 780, 540, 180);
  art(c, images, cue.artworkKey, 42, 836, 65);
  const used = block(c, cue.title, 124, 842, 20, palette.cream, 337, 3, 750);
  text(c, cue.artist, 124, 842 + used + 8, 15, "#e8e1dc", 500, 337);
  for (let i = 0; i < 4; i++) {
    const height = 7 + (Math.sin(time * 5 + i * 1.4) + 1) * 7;
    c.fillStyle = palette.mint;
    c.fillRect(477 + i * 5, 875 - height, 3, height);
  }
  c.restore();
}
export function storyDescription(story: Story, data: ReplaySnapshot) {
  const r = data.recap;
  switch (story.id) {
    case "intro":
      return `${data.label}. ${number(r.totalPlays)} plays.`;
    case "minutes":
      return `${number(minutes(r))} minutes of listening across ${r.activity.length} days.`;
    case "tracks":
      return r.topTracks
        .map((t) => `${t.name} by ${t.artist}, ${t.plays} plays`)
        .join("; ");
    case "artists":
      return r.topArtists.map((t) => `${t.name}, ${t.plays} plays`).join("; ");
    case "genres":
      return r.topGenres
        .map((t) => `${t.name}, ${Math.floor(t.listenedMs / 60000)} minutes`)
        .join("; ");
    case "habits":
      return `Most listening at ${favoriteHour(r)}. Longest streak ${r.longestStreak} days.`;
    case "personality":
      return `${personality(r).name}. ${personality(r).description}`;
    case "milestones":
      return `${r.totalPlays} plays and ${r.discoveredTracks} songs discovered.`;
    case "summary":
      return `${data.label}. ${minutes(r)} minutes, ${r.uniqueTracks} songs, ${r.uniqueArtists} artists, ${r.longestStreak} day streak.`;
  }
}
/** Shared, deterministic scene renderer: local artwork, typography and neon bloom in preview and exports. */
export function drawStory(
  canvas: HTMLCanvasElement,
  data: ReplaySnapshot,
  story: Story,
  time: number,
  images: ArtworkMap,
  reduce = false,
  cueOverride?: ReplayTrack,
) {
  const c = canvas.getContext("2d");
  if (!c) return;
  const index = Math.max(
    0,
    data.stories.findIndex((item) => item.id === story.id),
  );
  const cue = cueOverride ?? cueForStory(data, story, index);
  const r = data.recap,
    t = reduce ? 2 : time / 1000,
    drift = reduce ? 0 : t,
    enter = reduce ? 1 : ease(t / 1.1),
    accent = accents[story.id];
  c.save();
  c.scale(canvas.width / 540, canvas.height / 960);
  glow(c, drift, accent);
  // Carry MichoPlay's real app logo and wordmark into previews and exports.
  if (images.has(REPLAY_LOGO_KEY)) art(c, images, REPLAY_LOGO_KEY, 42, 42, 42);
  else {
    c.fillStyle = palette.mint;
    for (let i = 0; i < 5; i++)
      c.fillRect(49 + i * 5, 57 - (i % 3) * 3, 2, 8 + (i % 3) * 5);
  }
  text(c, "MichoPlay", 96, 72, 20, palette.cream, 750, 200);
  switch (story.id) {
    case "intro": {
      if (cue?.artworkKey) {
        c.save();
        c.globalAlpha = 0.42;
        art(c, images, cue.artworkKey, 165, 195, 290);
        c.restore();
      }
      for (let i = 0; i < 5; i++) {
        c.save();
        c.globalAlpha = 0.13;
        flower(
          c,
          270,
          402,
          150 + i * 28,
          7,
          drift * 0.08 + i * 0.3,
          accent,
          true,
        );
        c.restore();
      }
      c.save();
      c.globalAlpha = enter;
      c.translate(0, (1 - enter) * 28);
      text(c, "PLAY IT", 42, 380, 80);
      text(c, "BACK.", 42, 468, 105, accent);
      c.restore();
      text(c, number(r.totalPlays), 42, 637, 66, accent);
      text(
        c,
        r.totalPlays === 1 ? "play" : "plays",
        42,
        676,
        24,
        palette.cream,
        600,
      );
      break;
    }
    case "minutes": {
      block(
        c,
        "You made time\nfor music.".replace("\n", " "),
        42,
        240,
        49,
        palette.cream,
        430,
        2,
      );
      gradientNumber(
        c,
        number(Math.floor(minutes(r) * enter)),
        494,
        142,
        accent,
      );
      text(c, "minutes", 42, 552, 39);
      text(
        c,
        `${r.activity.length} ${r.activity.length === 1 ? "day" : "days"} of listening`,
        42,
        638,
        23,
        "#e8e1dc",
        500,
      );
      c.save();
      c.strokeStyle = accent;
      c.shadowBlur = 15;
      c.shadowColor = accent;
      c.lineWidth = 2;
      c.beginPath();
      for (let x = 0; x <= 456; x++) {
        const y =
          724 + Math.sin(x * 0.035 - drift * 2) * Math.sin(x * 0.012) * 24;
        if (!x) c.moveTo(42, y);
        else c.lineTo(42 + x, y);
      }
      c.stroke();
      c.restore();
      break;
    }
    case "tracks": {
      text(c, "Your top song.", 42, 205, 43);
      r.topTracks
        .slice(0, 3)
        .reverse()
        .forEach((track, reverse) => {
          const i = Math.min(2, r.topTracks.length - 1) - reverse;
          c.save();
          c.translate(270, 410 + (1 - enter) * 25);
          c.rotate((i - 1) * 0.13 + Math.sin(drift * 0.55 + i) * 0.014);
          art(c, images, track.artworkKey, -128 + i * 16, -128 - i * 13, 256);
          c.restore();
        });
      const top = r.topTracks[0];
      if (top) {
        const used = block(c, top.name, 42, 626, 40, palette.cream, 456, 3);
        text(
          c,
          `${number(top.plays)} plays`,
          42,
          Math.min(785, 626 + used + 20),
          22,
          accent,
          600,
        );
      }
      break;
    }
    case "artists": {
      text(c, "Your top artist.", 42, 205, 42);
      const top = r.topArtists[0];
      c.save();
      c.translate(270, 420);
      c.strokeStyle = accent;
      c.globalAlpha = 0.35;
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        c.ellipse(0, 0, 190, 105, (i * Math.PI) / 3, 0, Math.PI * 2);
        c.stroke();
      }
      c.restore();
      if (top) art(c, images, top.artworkKey, 173, 323, 194, true);
      r.topArtists.slice(1, 5).forEach((artist, i) => {
        const a = (i * Math.PI) / 2 + drift * 0.14;
        art(
          c,
          images,
          artist.artworkKey,
          270 + Math.cos(a) * 178 - 31,
          420 + Math.sin(a) * 120 - 31,
          62,
          true,
        );
      });
      if (top) {
        const used = block(c, top.name, 42, 654, 44, palette.cream, 456, 2);
        text(
          c,
          `${number(top.plays)} plays`,
          42,
          654 + used + 22,
          22,
          accent,
          600,
        );
      } else
        block(c, "Artist tags will bring this story to life.", 42, 650, 32);
      break;
    }
    case "genres": {
      text(c, "Your spectrum.", 42, 205, 44);
      c.save();
      c.globalAlpha = 0.13;
      flower(c, 430, 320, 180, 6, drift * 0.08, accent);
      c.restore();
      r.topGenres.forEach((genre, i) => {
        const y = 324 + i * 87;
        const p = reduce ? 1 : ease((t - [0, 0.08, 0.14, 0.19, 0.23][i]) / 0.9);
        text(c, genre.name, 42, y, 24, palette.cream, 750, 350);
        text(
          c,
          `${Math.floor(genre.listenedMs / 60000)} min`,
          408,
          y,
          14,
          "#e8e1dc",
          500,
          90,
        );
        const gradient = c.createLinearGradient(42, y, 498, y);
        gradient.addColorStop(0, i % 2 ? palette.blush : accent);
        gradient.addColorStop(1, palette.blush);
        c.fillStyle = gradient;
        c.shadowBlur = 10;
        c.shadowColor = accent;
        c.beginPath();
        c.roundRect(
          42,
          y + 19,
          Math.max(
            3,
            ((456 * genre.listenedMs) /
              Math.max(1, r.topGenres[0].listenedMs)) *
              p,
          ),
          9,
          4,
        );
        c.fill();
        c.shadowBlur = 0;
      });
      break;
    }
    case "habits": {
      text(c, "Your rhythm.", 42, 205, 45);
      text(c, `${r.activity.length} listening days`, 42, 258, 22, accent, 600);
      const values = new Map(
          r.activity.map((day) => [day.day, day.listenedMs]),
        ),
        max = Math.max(1, ...values.values());
      const end = new Date(r.end - 1);
      end.setHours(0, 0, 0, 0);
      end.setDate(end.getDate() - 83);
      for (let i = 0; i < 84; i++) {
        const date = new Date(end);
        date.setDate(date.getDate() + i);
        const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
          value = values.get(day) ?? 0;
        c.save();
        c.fillStyle = value ? accent : "#ffffff";
        c.globalAlpha = value ? 0.25 + (0.75 * value) / max : 0.08;
        c.beginPath();
        c.roundRect(42 + Math.floor(i / 7) * 38, 327 + (i % 7) * 35, 29, 27, 5);
        c.fill();
        c.restore();
      }
      text(c, favoriteHour(r), 42, 678, 55, accent);
      text(
        c,
        `${r.longestStreak}-day longest streak`,
        42,
        737,
        24,
        palette.cream,
        600,
      );
      break;
    }
    case "personality": {
      const p = personality(r);
      c.save();
      c.shadowColor = accent;
      c.shadowBlur = 35;
      flower(c, 270, 390, 159, p.shape, drift * 0.08, accent);
      c.restore();
      flower(c, 270, 390, 98, p.shape, -drift * 0.1, palette.ink);
      flower(c, 270, 390, 38, p.shape, drift * 0.15, palette.mint);
      const used = block(c, p.name, 42, 638, 47, palette.cream, 456, 2);
      block(c, p.description, 42, 638 + used + 30, 21, "#e8e1dc", 456, 2, 500);
      break;
    }
    case "milestones": {
      text(c, "Making waves.", 42, 215, 45);
      for (let i = 0; i < 7; i++) {
        const radius = 35 + ((i * 33 + drift * 20) % 235);
        c.save();
        c.globalAlpha = 0.5 * (1 - radius / 280);
        c.strokeStyle = accent;
        c.lineWidth = 2;
        c.beginPath();
        c.arc(270, 425, radius, 0, Math.PI * 2);
        c.stroke();
        c.restore();
      }
      gradientNumber(
        c,
        number(milestones.filter((m) => r.totalPlays >= m).at(-1) ?? 0),
        472,
        128,
        accent,
      );
      text(c, "plays", 42, 532, 35);
      text(
        c,
        `${number(r.discoveredTracks)} songs discovered`,
        42,
        696,
        27,
        palette.cream,
        700,
      );
      break;
    }
    case "summary": {
      text(c, "My Replay.", 42, 228, 64);
      text(c, data.label, 42, 272, 19, "#e8e1dc", 500);
      [
        [number(minutes(r)), "minutes"],
        [number(r.uniqueTracks), "songs"],
        [number(r.uniqueArtists), "artists"],
        [number(r.longestStreak), "day streak"],
      ].forEach(([value, label], i) => {
        const x = 42 + (i % 2) * 245,
          y = 392 + Math.floor(i / 2) * 138;
        text(c, value, x, y, 58, i % 2 ? palette.cream : accent, 900, 210);
        text(c, label, x, y + 37, 19, "#e8e1dc", 500);
      });
      const top = r.topTracks[0];
      if (top) {
        art(c, images, top.artworkKey, 42, 644, 98);
        block(c, top.name, 163, 674, 27, palette.cream, 331, 2);
        text(c, top.artist, 163, 738, 17, "#e8e1dc", 500, 331);
      } else text(c, "Your next favorite is waiting.", 42, 692, 27);
      break;
    }
  }
  nowPlaying(c, cue, images, drift);
  c.restore();
}
