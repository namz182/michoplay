import { useEffect, useRef, useState } from "react";

type Shape = "flower" | "star" | "heart" | "hexagon" | "diamond";
type Dot = { x: number; y: number; vx: number; vy: number; homeX: number; homeY: number; band: number };
type Engine = { setShape: (shape: Shape) => void };

const SHAPES: Shape[] = ["flower", "star", "heart", "hexagon", "diamond"];
const LABEL: Record<Shape, string> = { flower: "Flower", star: "Star", heart: "Heart", hexagon: "Hexagon", diamond: "Diamond" };
const DOTS = 3600;

function inside(shape: Shape, x: number, y: number) {
  const radius = Math.hypot(x, y);
  if (shape === "heart") {
    const px = x * 1.15;
    const py = y * 1.12 + .1;
    return (px * px + py * py - 1) ** 3 - px * px * py ** 3 <= 0;
  }
  if (shape === "diamond") return Math.abs(x) + Math.abs(y) <= 1;
  const angle = Math.atan2(y, x);
  if (shape === "star") return radius <= .68 + .28 * Math.cos(5 * angle);
  if (shape === "flower") return radius <= .7 + .22 * Math.cos(6 * angle);
  return radius <= Math.cos(Math.PI / 6) / Math.cos(((angle + Math.PI / 6) % (Math.PI / 3)) - Math.PI / 6);
}

function sample(shape: Shape) {
  const points: { x: number; y: number }[] = [];
  while (points.length < DOTS) {
    const x = Math.random() * 2 - 1;
    const y = Math.random() * 2 - 1;
    if (inside(shape, x, y)) points.push({ x, y });
  }
  return points.sort((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x));
}

export function ParticleVisualizer({ bands, playing }: { bands: number[]; playing: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<Engine | null>(null);
  const bandsRef = useRef(bands);
  const playingRef = useRef(playing);
  const colorRef = useRef("#cfc2ff");
  const [shape, setShape] = useState<Shape>("flower");
  const [color, setColor] = useState(() => {
    try { return localStorage.getItem("michoplay-visualizer-color") || "#cfc2ff"; }
    catch { return "#cfc2ff"; }
  });
  bandsRef.current = bands;
  playingRef.current = playing;
  colorRef.current = color;

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const context = element.getContext("2d");
    if (!context) return;
    let width = 1;
    let height = 1;
    let dpr = 1;
    let frame = 0;
    let phase = 0;
    const pointer = { x: 99, y: 99, active: false };
    let particles = sample("flower").map((point, index): Dot => {
      // Every live FFT band is repeated through both the radial and angular
      // structure. Low notes therefore do not only animate one side of the
      // shape; each dot still follows one real spectrum band.
      const angleCell = Math.floor((Math.atan2(point.y, point.x) + Math.PI) / (2 * Math.PI) * 16);
      const radialCell = Math.floor(Math.hypot(point.x, point.y) * 9);
      const band = (angleCell * 11 + radialCell * 7 + index * 3) % 32;
      return { x: point.x, y: point.y, vx: 0, vy: 0, homeX: point.x, homeY: point.y, band };
    });
    const resize = () => {
      const bounds = element.getBoundingClientRect();
      width = Math.max(1, bounds.width);
      height = Math.max(1, bounds.height);
      dpr = Math.min(2.5, window.devicePixelRatio || 1);
      element.width = Math.round(width * dpr);
      element.height = Math.round(height * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const setShape = (next: Shape) => {
      const homes = sample(next);
      particles.forEach((particle, index) => {
        particle.homeX = homes[index].x;
        particle.homeY = homes[index].y;
      });
    };
    const point = (event: PointerEvent) => {
      const bounds = element.getBoundingClientRect();
      pointer.x = (event.clientX - bounds.left) / Math.max(1, bounds.width) * 2 - 1;
      pointer.y = (event.clientY - bounds.top) / Math.max(1, bounds.height) * 2 - 1;
      pointer.active = true;
    };
    const leave = () => { pointer.active = false; };
    const draw = () => {
      const spectrum = bandsRef.current.map((value) => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0);
      const low = spectrum.slice(0, 6).reduce((sum, value) => sum + value, 0) / 6;
      const mids = spectrum.slice(6, 18).reduce((sum, value) => sum + value, 0) / 12;
      const highs = spectrum.slice(18).reduce((sum, value) => sum + value, 0) / 14;
      const energy = playingRef.current ? Math.min(1, low * .48 + mids * .36 + highs * .16) : 0;
      // Preserve the real bands but use the strongest live range as an
      // impact envelope. A kick or snare therefore has a clear visual hit,
      // rather than being diluted by the average of all 32 FFT bands.
      const impact = playingRef.current ? Math.min(1, Math.max(low, mids, highs) * .72 + energy * .55) : 0;
      const scale = Math.min(width, height) * (.334 + impact * .038);
      const cx = width / 2;
      const cy = height / 2;
      context.clearRect(0, 0, width, height);
      context.fillStyle = colorRef.current;
      phase += .025 + impact * .105;
      for (const particle of particles) {
        const rawBand = playingRef.current ? Math.max(0, Math.min(1, spectrum[particle.band] ?? 0)) : 0;
        const band = rawBand ** .62;
        const edge = Math.min(1, Math.hypot(particle.homeX, particle.homeY) * .9);
        const edgeResponse = .1 + edge * .9;
        const radius = Math.hypot(particle.homeX, particle.homeY) || 1;
        const normalX = particle.homeX / radius;
        const normalY = particle.homeY / radius;
        const tangentWave = Math.sin(particle.band * .86 + edge * 13 - phase) * band * edge * .034;
        const radialPulse = band * (.22 + (particle.band % 5) * .014) * edgeResponse + impact * .09 * edgeResponse;
        const targetX = particle.homeX * (1 + radialPulse) - normalY * tangentWave;
        const targetY = particle.homeY * (1 + radialPulse) + normalX * tangentWave;
        let pushX = 0;
        let pushY = 0;
        if (pointer.active) {
          const dx = particle.x - pointer.x;
          const dy = particle.y - pointer.y;
          const distance = Math.hypot(dx, dy) || .001;
          const force = Math.max(0, 1 - distance / .42) ** 2 * .027;
          pushX = dx / distance * force;
          pushY = dy / distance * force;
        }
        particle.vx = (particle.vx + (targetX - particle.x) * (.1 + edge * .1) + pushX) * .72;
        particle.vy = (particle.vy + (targetY - particle.y) * (.1 + edge * .1) + pushY) * .72;
        particle.x += particle.vx;
        particle.y += particle.vy;
        const dot = .72 + band * 1.72 * edgeResponse + impact * .72;
        context.globalAlpha = .46 + band * .5 + edge * .08;
        context.fillRect(cx + particle.x * scale - dot / 2, cy + particle.y * scale - dot / 2, dot, dot);
      }
      context.globalAlpha = 1;
      frame = requestAnimationFrame(draw);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    element.addEventListener("pointermove", point, { passive: true });
    element.addEventListener("pointerleave", leave);
    resize();
    engine.current = { setShape };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      element.removeEventListener("pointermove", point);
      element.removeEventListener("pointerleave", leave);
      engine.current = null;
    };
  }, []);

  useEffect(() => { engine.current?.setShape(shape); }, [shape]);

  return <div className="particle-visualizer"><button className="particle-canvas" type="button" aria-label={`Visualizer shape ${LABEL[shape]}. Click to change shape.`} onClick={() => setShape((current) => SHAPES[(SHAPES.indexOf(current) + 1) % SHAPES.length])}><canvas ref={canvas}/><span>Shape: {LABEL[shape]} · click to change</span></button><label className="particle-color"><span>Color</span><input type="color" value={color} aria-label="Visualizer color" onChange={(event) => { const next = event.target.value; setColor(next); try { localStorage.setItem("michoplay-visualizer-color", next); } catch {} }}/></label></div>;
}
