import { useEffect, useRef, useState } from "react";

type Shape = "flower" | "star" | "heart" | "hexagon" | "diamond" | "orb";
type Dot = { x: number; y: number; vx: number; vy: number; homeX: number; homeY: number; band: number };

const SHAPES: Shape[] = ["flower", "star", "heart", "hexagon", "diamond", "orb"];
const LABEL: Record<Shape, string> = {
  flower: "Flower", star: "Star", heart: "Heart", hexagon: "Hexagon", diamond: "Diamond", orb: "Orb",
};
const DOTS = 2_400;

function inside(shape: Shape, x: number, y: number) {
  const radius = Math.hypot(x, y);
  if (shape === "orb") return radius <= 1;
  if (shape === "heart") {
    const px = x * 1.12;
    const py = y * 1.08 + 0.12;
    return (px * px + py * py - 1) ** 3 - px * px * py ** 3 <= 0;
  }
  if (shape === "diamond") return Math.abs(x) + Math.abs(y) <= 1;
  const angle = Math.atan2(y, x);
  if (shape === "star") return radius <= 0.67 + 0.3 * Math.cos(5 * angle);
  if (shape === "flower") return radius <= 0.72 + 0.2 * Math.cos(6 * angle);
  return radius <= Math.cos(Math.PI / 6) / Math.cos(((angle + Math.PI / 6) % (Math.PI / 3)) - Math.PI / 6);
}

function sample(shape: Shape) {
  const points: { x: number; y: number }[] = [];
  while (points.length < DOTS) {
    const x = Math.random() * 2 - 1;
    const y = Math.random() * 2 - 1;
    if (inside(shape, x, y)) points.push({ x, y });
  }
  return points.sort((first, second) => Math.atan2(first.y, first.x) - Math.atan2(second.y, second.x));
}

export function ParticleVisualizer({ bands, playing }: { bands: number[]; playing: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const bandsRef = useRef(bands);
  const playingRef = useRef(playing);
  const colorRef = useRef("#d8c7ff");
  const particlesRef = useRef<Dot[]>([]);
  const [shape, setShape] = useState<Shape>("flower");
  const [color, setColor] = useState(() => {
    try { return localStorage.getItem("michoplay-visualizer-color") || "#d8c7ff"; }
    catch { return "#d8c7ff"; }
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
    const pointer = { x: 0, y: 0, active: false };
    const homes = sample("flower");
    particlesRef.current = homes.map((point, index) => {
      const angleCell = Math.floor((Math.atan2(point.y, point.x) + Math.PI) / (2 * Math.PI) * 16);
      const ringCell = Math.floor(Math.hypot(point.x, point.y) * 8);
      return { x: point.x, y: point.y, vx: 0, vy: 0, homeX: point.x, homeY: point.y, band: (angleCell * 7 + ringCell * 13 + index * 3) % 32 };
    });
    const resize = () => {
      const bounds = element.getBoundingClientRect();
      width = Math.max(1, bounds.width);
      height = Math.max(1, bounds.height);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      element.width = Math.round(width * dpr);
      element.height = Math.round(height * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const point = (event: PointerEvent) => {
      const bounds = element.getBoundingClientRect();
      pointer.x = (event.clientX - bounds.left) / Math.max(1, bounds.width) * 2 - 1;
      pointer.y = (event.clientY - bounds.top) / Math.max(1, bounds.height) * 2 - 1;
      pointer.active = true;
    };
    const draw = () => {
      const spectrum = Array.from({ length: 32 }, (_, index) => Math.max(0, Math.min(1, Number(bandsRef.current[index]) || 0)));
      const low = spectrum.slice(0, 7).reduce((total, value) => total + value, 0) / 7;
      const mids = spectrum.slice(7, 20).reduce((total, value) => total + value, 0) / 13;
      const highs = spectrum.slice(20).reduce((total, value) => total + value, 0) / 12;
      const impact = playingRef.current ? Math.min(1, Math.max(low * 1.1, mids * 0.84, highs * 0.7)) : 0;
      // Keep the silhouette inside the stage while using the available height;
      // the previous smaller scale made the visualizer look detached in full mode.
      const scale = Math.min(width, height) * (0.46 + impact * 0.06);
      const centerX = width / 2;
      const centerY = height / 2;
      context.clearRect(0, 0, width, height);
      context.fillStyle = colorRef.current;
      phase += 0.018 + impact * 0.08;
      for (const dot of particlesRef.current) {
        const band = playingRef.current ? spectrum[dot.band] ** 0.58 : 0;
        const radius = Math.hypot(dot.homeX, dot.homeY) || 1;
        const edge = Math.min(1, radius);
        const normalX = dot.homeX / radius;
        const normalY = dot.homeY / radius;
        // Each band is distributed over angles and rings, so a bass hit moves
        // the whole shape coherently without turning one side into a meter.
        const radial = band * (0.055 + edge * 0.16) + impact * edge * 0.052;
        const ripple = Math.sin(dot.band * 0.71 + edge * 12 - phase) * band * edge * 0.022;
        let forceX = 0;
        let forceY = 0;
        if (pointer.active) {
          const dx = dot.x - pointer.x;
          const dy = dot.y - pointer.y;
          const distance = Math.hypot(dx, dy) || 0.001;
          const force = Math.max(0, 1 - distance / 0.42) ** 2 * 0.028;
          forceX = dx / distance * force;
          forceY = dy / distance * force;
        }
        const targetX = dot.homeX * (1 + radial) - normalY * ripple;
        const targetY = dot.homeY * (1 + radial) + normalX * ripple;
        dot.vx = (dot.vx + (targetX - dot.x) * 0.16 + forceX) * 0.72;
        dot.vy = (dot.vy + (targetY - dot.y) * 0.16 + forceY) * 0.72;
        dot.x += dot.vx;
        dot.y += dot.vy;
        const size = 0.72 + band * 1.35 + impact * 0.45;
        context.globalAlpha = Math.min(1, 0.72 + band * 0.24 + edge * 0.08);
        context.fillRect(centerX + dot.x * scale - size / 2, centerY + dot.y * scale - size / 2, size, size);
      }
      context.globalAlpha = 1;
      frame = requestAnimationFrame(draw);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    element.addEventListener("pointermove", point, { passive: true });
    element.addEventListener("pointerleave", () => { pointer.active = false; });
    resize();
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      element.removeEventListener("pointermove", point);
    };
  }, []);

  useEffect(() => {
    const homes = sample(shape);
    particlesRef.current.forEach((dot, index) => {
      dot.homeX = homes[index].x;
      dot.homeY = homes[index].y;
    });
  }, [shape]);

  return <div className="particle-visualizer">
    <button className="particle-canvas" type="button" aria-label={`Visualizer shape ${LABEL[shape]}. Click to change shape.`} onClick={() => setShape((current) => SHAPES[(SHAPES.indexOf(current) + 1) % SHAPES.length])}>
      <canvas ref={canvas} />
      <span>Shape: {LABEL[shape]} · click to change</span>
    </button>
    <label className="particle-color"><span>Color</span><input type="color" value={color} aria-label="Visualizer color" onChange={(event) => { const next = event.target.value; setColor(next); try { localStorage.setItem("michoplay-visualizer-color", next); } catch { /* Storage can be disabled in private webviews. */ } }} /></label>
  </div>;
}
