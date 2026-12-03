import { drawBackgroundObjects } from "./backgroundObjects";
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
  c.save(); c.textAlign = "center"; c.fillText(value, 270, y); c.restore();
}
function centered(c: CanvasRenderingContext2D, value: string, y: number, size: number, color = palette.cream, width = 452, maxLines = 3, weight = 900) {
  c.save(); c.textAlign = "center";
  const height = block(c, value, 270, y, size, color, width, maxLines, weight);
  c.restore(); return height;
}
const playingLabels = new Map<string, { rows: string[]; width: number }>();
function nowPlaying(c: CanvasRenderingContext2D, cue: ReplayTrack | undefined, time: number) {
  if (!cue) return;
  const centerY = 121.5;
  c.save(); c.fillStyle = "#101112b8";
  c.beginPath(); c.roundRect(78, 94, 384, 55, 22); c.fill();
  font(c, 15, 700);
  const label = `${cue.title} · ${cue.artist}`;
  let layout = playingLabels.get(label);
  if (!layout) {
    const wrapped = lines(c, label, 320);
    const rows = wrapped.slice(0, 2);
    if (wrapped.length > 2) rows[1] = rows[1].slice(0, -1) + "…";
    layout = { rows, width: Math.max(0, ...rows.map(row => c.measureText(row).width)) };
    playingLabels.set(label, layout);
    if (playingLabels.size > 32) playingLabels.delete(playingLabels.keys().next().value!);
  }
  const iconX = 270 - (layout.width + 25) / 2;
  c.fillStyle = palette.mint;
  for (let i = 0; i < 3; i++) {
    const height = 6 + (Math.sin(time * 5 + i * 1.4) + 1) * 6;
    c.fillRect(iconX + i * 5, centerY - height / 2, 3, height);
  }
  c.fillStyle = palette.cream;
  c.textAlign = "center";
  c.textBaseline = "middle";
  layout.rows.forEach((row, i) => c.fillText(row, 282.5, centerY + (i - (layout.rows.length - 1) / 2) * 18));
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
  drawBackgroundObjects(c, story.id, t, palette, reduce);
  // Carry MichoPlay's real app logo and wordmark into previews and exports.
  if (images.has(REPLAY_LOGO_KEY)) art(c, images, REPLAY_LOGO_KEY, 183, 25, 34);
  else {
    c.fillStyle = palette.mint;
    for (let i = 0; i < 5; i++)
      c.fillRect(188 + i * 5, 38 - (i % 3) * 3, 2, 8 + (i % 3) * 5);
  }
  text(c, "MichoPlay", 228, 49, 18, palette.cream, 800, 155);
  c.save();
  c.globalAlpha = reduce ? 1 : ease(t / .65);
  switch (story.id) {
    case "intro": {
      c.save(); c.translate(270, 365 + (reduce ? 0 : Math.sin(drift * .8) * 10));
      const halo = c.createRadialGradient(0, 0, 30, 0, 0, 130);
      halo.addColorStop(0, palette.mint + "80"); halo.addColorStop(1, palette.blush + "00");
      c.fillStyle = halo; c.fillRect(-130, -130, 260, 260);
      if (images.has(REPLAY_LOGO_KEY)) art(c, images, REPLAY_LOGO_KEY, -80, -80, 160, true);
      else { c.fillStyle = palette.mint; c.beginPath(); c.arc(0, 0, 55, 0, Math.PI * 2); c.fill(); }
      c.restore();
      centered(c, "Your music. Your story.", 526 + (1 - enter) * 20, 52, palette.cream, 440, 2);
      centered(c, `${number(r.totalPlays)} plays. All yours.`, 665, 22, palette.blush, 440, 1, 750);
      break;
    }
    case "minutes": {
      centered(c, "You made time for music.", 320, 43, palette.blush, 440, 2);
      gradientNumber(c, number(Math.floor(minutes(r) * enter)), 535, 146, palette.mint);
      centered(c, "minutes of music.", 589, 29, palette.mint, 440, 1);
      centered(c, `Across ${r.activity.length} ${r.activity.length === 1 ? "day" : "days"} of listening.`, 663, 19, palette.cream, 440, 2, 650);
      break;
    }
    case "tracks": {
      const top = r.topTracks[0];
      const artworkKey = top?.artworkKey ?? cue?.artworkKey ?? null;
      const arrival = reduce ? 1 : ease(t / .9);
      c.save(); c.globalAlpha *= arrival;
      art(c, images, artworkKey, 48, 206 + (1 - arrival) * 24, 444);
      c.restore();
      centered(c, "The song you kept coming back to", 705, 22, palette.blush, 444, 2, 800);
      const used = centered(c, top?.name ?? cue?.title ?? "Your next favorite is waiting.", 762, 36, palette.blush, 450, 2);
      centered(c, top ? `${top.artist} · ${number(top.plays)} plays` : cue?.artist ?? "", 770 + used, 19, palette.cream, 440, 2, 650);
      break;
    }
    case "artists": {
      centered(c, "The artist in your orbit.", 211, 34, palette.mint, 440, 2);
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
        const spread = reduce ? 1 : ease((t - .1) / .8);
        art(
          c,
          images,
          artist.artworkKey,
          270 + Math.cos(a) * 178 * spread - 31,
          420 + Math.sin(a) * 120 * spread - 31,
          62,
          true,
        );
      });
      if (top) {
        const used = centered(c, top.name, 669, 44, palette.blush, 450, 2);
        centered(c, `${number(top.plays)} plays`, 675 + used + 22, 22, palette.mint, 440, 1, 700);
      } else
        centered(c, "Your artists will find their place here.", 660, 30);
      break;
    }
    case "genres": {
      centered(c, "Your music has many colors.", 214, 35, palette.mint, 440, 2);
      r.topGenres.slice(0, 5).forEach((genre, i) => {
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
        c.shadowBlur = 0;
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
      centered(c, "You found your rhythm.", 214, 35, palette.blush, 440, 2);
      centered(c, `${r.activity.length} listening days`, 280, 22, palette.mint, 440, 1, 650);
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
        const reveal = reduce ? 1 : ease((t - Math.floor(i / 7) * .025) / .7);
        c.globalAlpha = (value ? .25 + (.75 * value) / max : .08) * reveal;
        c.beginPath();
        c.roundRect(42 + Math.floor(i / 7) * 38, 327 + (i % 7) * 35, 29, 27, 5);
        c.fill();
        c.restore();
      }
      centered(c, r.totalListenedMs ? favoriteHour(r) : "Your rhythm awaits", 691, 45, palette.mint, 440, 2);
      centered(c, `${r.longestStreak}-day longest streak`, 765, 24, palette.cream, 440, 1, 700);
      break;
    }
    case "personality": {
      const p = personality(r);
      // A fingerprint made from open curves; data changes its spacing and cadence.
      c.save(); c.translate(270, 385); c.rotate(-.18);
      c.lineCap = "round";
      for (let i = 0; i < 16; i++) {
        const radius = 25 + i * 9;
        c.strokeStyle = i % 3 === 0 ? palette.mint : accent;
        c.globalAlpha = .4 + (i % 3) * .2;
        c.lineWidth = i % 4 === 0 ? 5 : 2;
        c.beginPath();
        for (let step = 0; step <= 64; step++) {
          const angle = .4 + step / 64 * Math.PI * 1.65 * (reduce ? 1 : ease(t / 1.1));
          const x = Math.cos(angle) * radius + Math.sin(angle * 2 + drift * .5) * p.shape;
          const y = Math.sin(angle) * radius * 1.1;
          if (!step) c.moveTo(x, y); else c.lineTo(x, y);
        }
        c.stroke();
      }
      c.restore();
      const used = centered(c, p.name, 650, 44, palette.blush, 450, 2);
      centered(c, p.description, 660 + used + 30, 21, palette.cream, 440, 3, 650);
      break;
    }
    case "milestones": {
      centered(c, "Small plays. Lasting echoes.", 240, 37, palette.blush, 440, 2);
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
      centered(c, "plays", 545, 35, palette.mint, 440, 1);
      centered(c, `${number(r.discoveredTracks)} songs discovered`, 716, 27, palette.cream, 440, 2, 750);
      break;
    }
    case "summary": {
      centered(c, "This sounds like you.", 220, 42, palette.blush, 450, 2);
      centered(c, data.label, 318, 19, palette.cream, 440, 1, 650);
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
  c.restore();
  nowPlaying(c, cue, drift);
  c.restore();
}
