import {
  favoriteHour,
  milestones,
  minutes,
  number,
  personality,
} from "./model";
import type { ReplaySnapshot, Story, StoryId } from "./types";

export type ArtworkMap = Map<string, HTMLImageElement>;
export const palette = {
  ink: "#1d1925",
  cream: "#f5eee8",
  blush: "#f5c6be",
  mint: "#d8eee4",
  violet: "#73608d",
  peach: "#de876f",
};
const palettes: Record<StoryId, [string, string, string]> = {
  intro: [palette.ink, palette.cream, palette.blush],
  minutes: [palette.blush, palette.ink, palette.cream],
  tracks: [palette.cream, palette.ink, palette.peach],
  artists: [palette.mint, palette.ink, palette.violet],
  genres: [palette.ink, palette.cream, palette.mint],
  habits: [palette.cream, palette.ink, palette.violet],
  personality: [palette.violet, palette.cream, palette.blush],
  milestones: [palette.blush, palette.ink, palette.violet],
  summary: [palette.mint, palette.ink, palette.peach],
};
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const ease = (v: number) => 1 - Math.pow(1 - clamp(v), 4);
function text(
  c: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  size: number,
  color: string,
  weight = 800,
  max = 440,
) {
  c.fillStyle = color;
  c.font = `${weight} ${size}px Manrope, "Avenir Next", system-ui, sans-serif`;
  while (size > 10 && c.measureText(value).width > max) {
    size -= 1;
    c.font = `${weight} ${size}px Manrope, "Avenir Next", system-ui, sans-serif`;
  }
  c.fillText(value, x, y);
}
function wrap(
  c: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  size: number,
  color: string,
  max = 440,
  maxLines = 3,
) {
  c.font = `800 ${size}px Manrope, "Avenir Next", system-ui, sans-serif`;
  const lines: string[] = [];
  let line = "";
  for (const word of value.trim().split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word;
    if (c.measureText(candidate).width <= max) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    // Long unbroken titles and scripts without spaces still stay inside the frame.
    for (const char of Array.from(word)) {
      if (line && c.measureText(line + char).width > max) {
        lines.push(line);
        line = "";
      }
      line += char;
    }
  }
  if (line) lines.push(line);
  lines
    .slice(0, maxLines)
    .forEach((value, index) =>
      text(
        c,
        index === maxLines - 1 && lines.length > maxLines
          ? value.slice(0, -1) + "…"
          : value,
        x,
        y + index * size * 1.1,
        size,
        color,
        800,
        max,
      ),
    );
  return Math.min(lines.length, maxLines) * size * 1.1;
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
  for (let i = 0; i <= 240; i++) {
    const a = (i / 240) * Math.PI * 2;
    const rad = r * (0.78 + 0.22 * Math.cos(a * petals));
    const px = Math.cos(a) * rad,
      py = Math.sin(a) * rad;
    if (i === 0) c.moveTo(px, py);
    else c.lineTo(px, py);
  }
  c.closePath();
  if (outline) {
    c.strokeStyle = color;
    c.lineWidth = 3;
    c.stroke();
  } else {
    c.fillStyle = color;
    c.fill();
  }
  c.restore();
}
function artwork(
  c: CanvasRenderingContext2D,
  images: ArtworkMap,
  key: string | null,
  x: number,
  y: number,
  size: number,
  color: string,
  round = false,
) {
  c.save();
  c.beginPath();
  if (round) c.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  else c.roundRect(x, y, size, size, 8);
  c.clip();
  c.fillStyle = color;
  c.fillRect(x, y, size, size);
  const img = key ? images.get(key) : null;
  if (img) {
    const ratio = Math.max(size / img.width, size / img.height);
    c.drawImage(
      img,
      x + (size - img.width * ratio) / 2,
      y + (size - img.height * ratio) / 2,
      img.width * ratio,
      img.height * ratio,
    );
  } else {
    c.globalAlpha = 0.55;
    flower(c, x + size / 2, y + size / 2, size * 0.38, 8, 0, palette.ink);
    c.fillStyle = palette.cream;
    c.beginPath();
    c.arc(x + size / 2, y + size / 2, size * 0.08, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}
function header(c: CanvasRenderingContext2D, label: string, fg: string) {
  c.fillStyle = fg;
  for (let i = 0; i < 5; i++)
    c.fillRect(42 + i * 6, 95 - (i % 3) * 4, 3, 13 + (i % 3) * 8);
  text(c, "MichoPlay", 82, 111, 19, fg, 800);
  text(c, "Replay", 42, 144, 13, fg, 500);
  text(c, label, 260, 111, 13, fg, 600, 238);
}
function bottom(c: CanvasRenderingContext2D, story: Story, fg: string) {
  text(c, story.title, 42, 880, 14, fg, 600);
  text(c, "Your music. Your story.", 42, 905, 12, fg, 500);
  c.save();
  c.translate(475, 885);
  c.strokeStyle = fg;
  c.lineWidth = 2;
  c.beginPath();
  c.arc(0, 0, 16, -Math.PI * 0.8, Math.PI * 0.65);
  c.stroke();
  c.beginPath();
  c.moveTo(-16, -9);
  c.lineTo(-16, -20);
  c.lineTo(-5, -20);
  c.stroke();
  c.restore();
}
export function storyDescription(story: Story, data: ReplaySnapshot) {
  const r = data.recap;
  switch (story.id) {
    case "intro":
      return `${data.label}. Your music, your story. ${number(r.totalPlays)} plays so far.`;
    case "minutes":
      return `${number(minutes(r))} minutes of listening, across ${r.activity.length} active days.`;
    case "tracks":
      return `Top songs: ${r.topTracks.map((t) => `${t.name} by ${t.artist}, ${t.plays} plays`).join("; ")}.`;
    case "artists":
      return `Top artists: ${r.topArtists.map((t) => `${t.name}, ${t.plays} plays`).join("; ")}.`;
    case "genres":
      return `Top genres: ${r.topGenres.map((t) => `${t.name}, ${number(Math.floor(t.listenedMs / 60000))} minutes`).join("; ")}.`;
    case "habits":
      return `Your favorite hour is ${favoriteHour(r)}. Your longest listening streak is ${r.longestStreak} days.`;
    case "personality":
      return `${personality(r).name}. ${personality(r).description}`;
    case "milestones":
      return `${r.totalPlays} qualified plays and ${r.discoveredTracks} songs discovered in this period.`;
    case "summary":
      return `${data.label}: ${minutes(r)} minutes, ${r.uniqueTracks} songs, ${r.uniqueArtists} artists, ${r.longestStreak} day streak. Top song: ${r.topTracks[0]?.name ?? "Your next favorite is waiting"}.`;
  }
}
/** A pure scene renderer shared by the player, PNG cards and video exports. Time is in milliseconds. */
export function drawStory(
  canvas: HTMLCanvasElement,
  data: ReplaySnapshot,
  story: Story,
  time: number,
  images: ArtworkMap,
  reduce = false,
) {
  const c = canvas.getContext("2d");
  if (!c) return;
  c.save();
  c.scale(canvas.width / 540, canvas.height / 960);
  const [bg, fg, accent] = palettes[story.id];
  const r = data.recap;
  const t = reduce ? 2 : time / 1000;
  const enter = reduce ? 1 : ease(t / 1.1);
  const drift = reduce ? 0 : t;
  c.fillStyle = bg;
  c.fillRect(0, 0, 540, 960);
  // Faint printed-paper lines add texture without remote assets or pixel buffers.
  c.save();
  c.globalAlpha = 0.035;
  c.strokeStyle = fg;
  c.lineWidth = 0.5;
  for (let y = 0; y < 960; y += 5) {
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(540, y);
    c.stroke();
  }
  c.restore();
  header(c, data.label, fg);
  switch (story.id) {
    case "intro": {
      c.save();
      c.translate(270, 440);
      c.rotate(-0.17 + Math.sin(drift * 0.3) * 0.04);
      for (let i = 10; i >= 0; i--) {
        const phase = (i / 11 + drift * 0.09) % 1;
        const scale = 0.14 + phase * 2.2;
        c.save();
        c.scale(scale, scale);
        c.strokeStyle = i % 2 ? palette.blush : palette.mint;
        c.globalAlpha = (1 - phase) * 0.6;
        c.lineWidth = 3 / scale;
        c.beginPath();
        c.roundRect(-230, -270, 460, 540, 150);
        c.stroke();
        c.restore();
      }
      c.restore();
      c.save();
      c.globalAlpha = enter;
      c.translate(0, (1 - enter) * 35);
      text(c, "Every beat", 42, 384, 66, fg);
      text(c, "leaves", 42, 457, 66, fg);
      text(c, "a little you.", 42, 530, 66, fg);
      c.restore();
      text(
        c,
        r.totalListenedMs
          ? "Let’s play it back."
          : "Your first chapter starts with a song.",
        42,
        646,
        20,
        accent,
        600,
      );
      text(
        c,
        r.totalListenedMs
          ? `${number(r.totalPlays)} plays. A story only you could make.`
          : "Listen in MichoPlay. Watch your story grow.",
        42,
        683,
        14,
        fg,
        500,
      );
      break;
    }
    case "minutes": {
      for (let i = 0; i < 3; i++) {
        c.save();
        c.globalAlpha = 0.16;
        flower(
          c,
          475 + i * 25,
          290 + i * 24,
          220,
          8,
          drift * 0.06 + i * 0.2,
          accent,
          true,
        );
        c.restore();
      }
      text(c, "You made time", 42, 270, 45, fg);
      text(c, "for the feeling.", 42, 322, 45, fg);
      const value = number(Math.floor(minutes(r) * enter));
      c.save();
      c.beginPath();
      c.rect(38, 360, 470, 150);
      c.clip();
      text(c, value, 38, 495 + (1 - enter) * 130, 130, fg, 900, 465);
      c.restore();
      text(c, "minutes of music.", 42, 548, 32, fg);
      text(
        c,
        minutes(r) >= 1440
          ? `That’s ${(minutes(r) / 1440).toFixed(1)} days with a soundtrack.`
          : `Across ${r.activity.length} ${r.activity.length === 1 ? "day" : "days"} that sounded like you.`,
        42,
        648,
        18,
        fg,
        500,
      );
      c.strokeStyle = fg;
      c.lineWidth = 2;
      c.beginPath();
      for (let x = 0; x < 456; x++) {
        const wave = Math.sin(x * 0.034 - drift * 2) * Math.sin(x * 0.011) * 30;
        if (x === 0) c.moveTo(42 + x, 747 + wave);
        else c.lineTo(42 + x, 747 + wave);
      }
      c.stroke();
      break;
    }
    case "tracks": {
      text(c, "Some songs", 42, 214, 48, fg);
      text(c, "just stay.", 42, 269, 48, fg);
      r.topTracks
        .slice(0, 3)
        .reverse()
        .forEach((track, reverse) => {
          const i = Math.min(2, r.topTracks.length - 1) - reverse;
          const e = reduce ? 1 : ease((t - i * 0.075) / 0.9);
          c.save();
          c.translate(270, 433 + (1 - e) * 50);
          c.rotate((i - 1) * 0.16 + Math.sin(drift * 0.7 + i) * 0.018);
          artwork(
            c,
            images,
            track.artworkKey,
            -104 + i * 20,
            -104 - i * 12,
            208,
            [palette.blush, palette.mint, accent][i],
          );
          c.restore();
        });
      const top = r.topTracks[0];
      if (top) {
        wrap(c, top.name, 42, 629, 34, fg, 456, 2);
        text(c, top.artist, 42, 711, 18, fg, 500);
        text(
          c,
          `${number(top.plays)} plays. Still not enough.`,
          42,
          752,
          18,
          fg,
          600,
        );
      }
      break;
    }
    case "artists": {
      text(c, "Good company.", 42, 214, 47, fg);
      text(c, "Great taste.", 42, 267, 47, fg);
      const top = r.topArtists[0];
      c.save();
      c.translate(270, 468);
      c.strokeStyle = accent;
      c.globalAlpha = 0.45;
      c.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        c.ellipse(0, 0, 188, 95, (i * Math.PI) / 3, 0, Math.PI * 2);
        c.stroke();
      }
      c.restore();
      if (top)
        artwork(c, images, top.artworkKey, 184, 382, 172, palette.blush, true);
      r.topArtists.slice(1, 5).forEach((artist, i) => {
        const a = (i * Math.PI) / 2 + drift * 0.16;
        artwork(
          c,
          images,
          artist.artworkKey,
          270 + Math.cos(a) * 175 - 32,
          468 + Math.sin(a) * 115 - 32,
          64,
          palette.cream,
          true,
        );
      });
      if (top) {
        wrap(c, top.name, 42, 700, 39, fg, 456, 2);
        text(c, `${top.plays} plays in your orbit.`, 42, 800, 18, fg, 500);
      } else
        text(c, "Add artist tags to meet your inner circle.", 42, 730, 20, fg);
      break;
    }
    case "genres": {
      c.save();
      c.globalAlpha = 0.25;
      flower(c, 435, 300, 230, 5, drift * 0.12, accent);
      flower(c, 370, 300, 160, 7, -drift * 0.08, palette.blush);
      c.restore();
      text(c, "You contain", 42, 215, 48, fg);
      text(c, "multitudes.", 42, 271, 48, fg);
      r.topGenres.forEach((genre, i) => {
        const y = 395 + i * 78;
        const p = reduce ? 1 : ease((t - [0, 0.08, 0.14, 0.19, 0.23][i]) / 0.9);
        text(c, genre.name, 42, y, 21, fg, 700, 350);
        text(
          c,
          `${number(Math.floor(genre.listenedMs / 60000))} min`,
          410,
          y,
          14,
          fg,
          500,
          86,
        );
        c.fillStyle = i % 2 ? palette.blush : accent;
        c.beginPath();
        c.roundRect(
          42,
          y + 14,
          Math.max(
            2,
            ((456 * genre.listenedMs) /
              Math.max(1, r.topGenres[0].listenedMs)) *
              p,
          ),
          9,
          4,
        );
        c.fill();
      });
      break;
    }
    case "habits": {
      text(c, "You have", 42, 214, 48, fg);
      text(c, "a rhythm.", 42, 270, 48, fg);
      text(
        c,
        `${r.activity.length} days, filled with sound.`,
        42,
        329,
        19,
        fg,
        500,
      );
      const values = new Map(
        r.activity.map((day) => [day.day, day.listenedMs]),
      );
      const max = Math.max(1, ...values.values());
      const end = new Date(r.end - 1);
      end.setHours(0, 0, 0, 0);
      end.setDate(end.getDate() - 83);
      for (let i = 0; i < 84; i++) {
        const date = new Date(end);
        date.setDate(date.getDate() + i);
        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
        const value = values.get(key) ?? 0;
        const x = 42 + Math.floor(i / 7) * 38;
        const y = 390 + (i % 7) * 34;
        c.save();
        c.globalAlpha = reduce ? 1 : ease((t - (i / 84) * 0.4) / 0.6);
        c.fillStyle = accent;
        c.globalAlpha *= value ? 0.25 + (0.75 * value) / max : 0.09;
        c.beginPath();
        c.roundRect(x, y, 29, 26, 5);
        c.fill();
        c.restore();
      }
      text(c, `Your hour: ${favoriteHour(r)}`, 42, 723, 30, fg);
      text(
        c,
        `Your longest streak: ${r.longestStreak} days.`,
        42,
        774,
        21,
        fg,
        500,
      );
      break;
    }
    case "personality": {
      const p = personality(r);
      flower(c, 270, 404, 175 * enter, p.shape, drift * 0.09, palette.blush);
      flower(c, 270, 404, 110, p.shape, -drift * 0.13, bg);
      flower(c, 270, 404, 45, p.shape, drift * 0.17, palette.mint);
      text(c, "Sounds like you.", 42, 205, 38, fg);
      wrap(c, p.name, 42, 668, 48, fg, 456, 2);
      wrap(c, p.description, 42, 782, 20, fg, 456, 2);
      break;
    }
    case "milestones": {
      const achieved = milestones.filter((m) => r.totalPlays >= m).at(-1) ?? 0;
      for (let i = 0; i < 7; i++) {
        const radius = 40 + ((i * 34 + drift * 22) % 255);
        c.save();
        c.globalAlpha = 0.5 * (1 - radius / 300);
        c.strokeStyle = accent;
        c.lineWidth = 2;
        c.beginPath();
        c.arc(270, 442, radius, 0, Math.PI * 2);
        c.stroke();
        c.restore();
      }
      text(c, "Look at you go.", 42, 220, 45, fg);
      text(c, number(achieved), 42, 493, 125, fg, 900, 456);
      text(c, "plays. A new echo.", 42, 554, 31, fg);
      text(
        c,
        `${number(r.discoveredTracks)} songs discovered.`,
        42,
        704,
        23,
        fg,
      );
      text(c, "And there’s so much more to hear.", 42, 751, 18, fg, 500);
      break;
    }
    case "summary": {
      c.save();
      c.globalAlpha = 0.2;
      flower(c, 470, 177, 180, 9, drift * 0.06, accent);
      c.restore();
      c.save();
      c.beginPath();
      c.rect(40, 165, 470, 135);
      c.clip();
      text(c, "My Replay.", 42, 250 + (1 - enter) * 100, 64, fg);
      c.restore();
      const stats = [
        [number(minutes(r)), "minutes"],
        [number(r.uniqueTracks), "songs"],
        [number(r.uniqueArtists), "artists"],
        [number(r.longestStreak), "day streak"],
      ];
      stats.forEach(([value, label], i) => {
        const x = 42 + (i % 2) * 245,
          y = 367 + Math.floor(i / 2) * 137;
        text(c, value, x, y, 54, fg, 900, 210);
        text(c, label, x, y + 35, 18, fg, 500);
      });
      const top = r.topTracks[0];
      if (top) {
        artwork(c, images, top.artworkKey, 42, 636, 94, palette.blush);
        text(c, "My most played", 158, 659, 13, fg, 500);
        wrap(c, top.name, 158, 691, 23, fg, 335, 2);
        text(c, top.artist, 158, 755, 15, fg, 500, 335);
      } else {
        text(c, "This is only the beginning.", 42, 679, 26, fg);
        text(c, "Play something you love.", 42, 726, 19, fg, 500);
      }
      break;
    }
  }
  bottom(c, story, fg);
  c.restore();
}
