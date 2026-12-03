import type { StoryId } from "./types";

type Colors = { blush: string; cream: string; mint: string; ink: string };
const textures = new Map<string, HTMLCanvasElement>();
let grain: HTMLCanvasElement | undefined;

/** All diffusion and grain are baked once; animation only transforms small textures. */
function glowTexture(kind: "island" | "arc", colors: Colors) {
  const key = kind + colors.blush + colors.mint;
  let texture = textures.get(key);
  if (texture) return texture;
  texture = document.createElement("canvas");
  texture.width = 512; texture.height = 384;
  const c = texture.getContext("2d")!;
  if (kind === "island") {
    const light = c.createRadialGradient(256, 192, 0, 256, 192, 185);
    light.addColorStop(0, colors.mint + "30");
    light.addColorStop(.18, colors.mint + "c0");
    light.addColorStop(.32, colors.cream);
    light.addColorStop(.42, colors.mint + "f0");
    light.addColorStop(.59, colors.blush + "df");
    light.addColorStop(.77, colors.blush + "52");
    light.addColorStop(1, colors.blush + "00");
    c.fillStyle = light; c.fillRect(0, 0, 512, 384);
  } else {
    const path = () => { c.beginPath(); c.moveTo(60, 245); c.bezierCurveTo(140, 115, 370, 115, 452, 245); };
    c.lineCap = "round";
    c.filter = "blur(8px)";
    for (const [width, color, blur] of [[78, colors.blush, 35], [46, colors.mint, 20], [12, colors.cream, 12]] as const) {
      c.strokeStyle = color; c.lineWidth = width; c.shadowColor = color; c.shadowBlur = blur; path(); c.stroke();
    }
  }
  textures.set(key, texture);
  return texture;
}
function noiseTile() {
  if (grain) return grain;
  grain = document.createElement("canvas"); grain.width = grain.height = 160;
  const c = grain.getContext("2d")!, pixels = c.createImageData(160, 160);
  let seed = 937;
  for (let i = 0; i < pixels.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const value = seed >>> 24;
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = value;
    pixels.data[i + 3] = 22;
  }
  c.putImageData(pixels, 0, 0);
  return grain;
}
function island(c: CanvasRenderingContext2D, texture: HTMLCanvasElement, x: number, y: number, width: number, height: number, angle: number, opacity = 1) {
  c.save(); c.translate(x, y); c.rotate(angle); c.globalAlpha *= opacity;
  c.drawImage(texture, -width / 2, -height / 2, width, height); c.restore();
}
export function drawBackgroundObjects(c: CanvasRenderingContext2D, scene: StoryId, time: number, colors: Colors, reduced: boolean) {
  const t = reduced ? 0 : time, pulse = Math.sin(t * .7), drift = Math.sin(t * .32) * 35;
  const field = glowTexture("island", colors), arc = glowTexture("arc", colors);
  c.save(); c.fillStyle = "#101112"; c.fillRect(0, 0, 540, 960);
  switch (scene) {
    case "intro":
      for (let i = 0; i < 4; i++) {
        const size = 580 - i * 104;
        island(c, arc, 270, 45 + i * 63 + pulse * 6, size, size * .46, 0, .95);
        island(c, arc, 270, 930 - i * 53 - pulse * 6, size, size * .46, Math.PI, .9);
      }
      break;
    case "minutes":
      island(c, field, 170 + drift, 80, 720, 270, -.3);
      island(c, field, 465, 125 + pulse * 15, 480, 200, .25);
      island(c, field, 230 - drift, 890, 850, 290, -.24);
      island(c, field, -40, 760 + pulse * 24, 380, 250, -.5, .8);
      break;
    case "tracks":
      for (let i = 0; i < 5; i++) {
        const side = i % 2 ? -1 : 1;
        island(c, field, 270 + side * (190 + Math.sin(t * .35 + i) * 70), 70 + i * 200, 390 + i * 25, 210, side * (.65 + pulse * .08), .85);
      }
      break;
    case "artists":
      island(c, field, 270, 415, 720, 650, t * .045, .72);
      island(c, field, 480 + drift, 40, 490, 180, -.5);
      island(c, field, 10 - drift, 900, 650, 230, .4);
      break;
    case "genres":
      for (let i = 0; i < 4; i++)
        island(c, field, 350 + Math.sin(t * .4 + i) * 180, 70 + i * 275, 850, 230, -.55 + i * .18, .8);
      break;
    case "habits":
      for (let i = 0; i < 3; i++) {
        island(c, arc, 50 + i * 260, 70 + Math.sin(t * .4 + i) * 20, 420, 190, -.55 + i * .3, .8);
        island(c, field, 100 + i * 230 - drift, 900, 470, 200, -.4, .9);
      }
      break;
    case "personality":
      island(c, field, 270, 365, 660 + pulse * 30, 610 - pulse * 30, -.4, .7);
      island(c, field, -40, 100 + drift, 600, 180, .7, .9);
      island(c, field, 540, 880 - drift, 680, 230, -.5);
      break;
    case "milestones":
      for (let i = 0; i < 5; i++) {
        const phase = (i / 5 + t * .035) % 1;
        island(c, field, i % 2 ? 510 : 0, 1100 - phase * 1300, 420, 200, i * .5 + pulse * .12, .9);
      }
      break;
    case "summary":
      island(c, field, 220 + drift, 15, 900, 280, -.13);
      island(c, arc, 270, 900 + pulse * 14, 740, 330, Math.PI, .9);
      island(c, field, 570, 520, 350, 610, .1, .6);
      break;
  }
  // Keep the storytelling space dark while color lives at the edges.
  const vignette = c.createRadialGradient(270, 470, 80, 270, 470, 480);
  vignette.addColorStop(0, "#10111270"); vignette.addColorStop(.6, "#10111220"); vignette.addColorStop(1, "#10111200");
  c.fillStyle = vignette; c.fillRect(0, 0, 540, 960);
  c.fillStyle = c.createPattern(noiseTile(), "repeat")!; c.fillRect(0, 0, 540, 960);
  c.restore();
}
