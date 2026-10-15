import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const HEXAGON = "M59.53 8.5 81.18 21Q90.7 26.5 90.7 37.5v25q0 11-9.52 16.5L59.53 91.5Q50 97 40.47 91.5L18.82 79Q9.3 73.5 9.3 62.5v-25q0-11 9.52-16.5L40.47 8.5Q50 3 59.53 8.5Z";

/** A portal keeps the face aligned even when the app shell is zoomed. */
export function EyePauseTracker({ active }: { active: boolean }) {
  const layer = useRef<HTMLDivElement>(null);
  const eyes = useRef<(SVGGElement | null)[]>([]);

  useEffect(() => {
    const root = layer.current;
    const button = document.querySelector<HTMLElement>(".player-bar .play-button");
    if (!active || !root || !button) return;
    const sync = () => {
      const rect = button.getBoundingClientRect();
      root.style.width = `${rect.width}px`;
      root.style.height = `${rect.height}px`;
      root.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0)`;
    };
    const turn = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 };
    let frame = 0;
    let previous = 0;
    const aim = (event: PointerEvent) => {
      const rect = button.getBoundingClientRect();
      const dx = event.clientX - (rect.left + rect.width / 2);
      const dy = event.clientY - (rect.top + rect.height / 2);
      const distance = Math.hypot(dx, dy) || 1;
      const strength = Math.min(.82, Math.tanh(distance / 100) * .9);
      turn.tx = dx / distance * strength;
      turn.ty = dy / distance * strength;
    };
    const rest = () => { turn.tx = 0; turn.ty = 0; };
    const draw = (now: number) => {
      const dt = previous ? Math.min(2.5, (now - previous) / 16.67) : 1;
      previous = now;
      const damping = .175;
      turn.vx += ((turn.tx - turn.x) * .064 - turn.vx * damping) * dt;
      turn.vy += ((turn.ty - turn.y) * .064 - turn.vy * damping) * dt;
      turn.x += turn.vx * dt;
      turn.y += turn.vy * dt;
      const yaw = Math.asin(clamp(turn.x, -.92, .92));
      const pitch = -Math.asin(clamp(turn.y, -.92, .92));
      [-.19, .19].forEach((x0, index) => {
        const eye = eyes.current[index];
        if (!eye) return;
        const z0 = Math.sqrt(1 - x0 * x0);
        const x1 = x0 * Math.cos(yaw) + z0 * Math.sin(yaw);
        const z1 = -x0 * Math.sin(yaw) + z0 * Math.cos(yaw);
        const y2 = -z1 * Math.sin(pitch);
        const z2 = z1 * Math.cos(pitch);
        eye.setAttribute("transform", `translate(${50 + x1 * 50} ${50 + y2 * 50}) scale(${.35 + .65 * Math.max(0, z2)} 1)`);
        eye.style.opacity = z2 < .04 ? "0" : "1";
      });
      frame = requestAnimationFrame(draw);
    };
    sync();
    window.addEventListener("resize", sync);
    window.addEventListener("scroll", sync, true);
    window.addEventListener("pointermove", aim, { passive: true });
    window.addEventListener("blur", rest);
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", sync);
      window.removeEventListener("scroll", sync, true);
      window.removeEventListener("pointermove", aim);
      window.removeEventListener("blur", rest);
    };
  }, [active]);

  if (typeof document === "undefined") return null;
  return createPortal(<div ref={layer} className={`eye-pause-tracker ${active ? "active" : ""}`} aria-hidden="true"><svg viewBox="0 0 100 100"><path className="eye-pause-shell" d={HEXAGON}/>{[0, 1].map((index) => <g key={index} ref={(node) => { eyes.current[index] = node; }} transform={`translate(${index ? 60 : 40} 50)`}><rect className="eye-pause-eye" x="-4.5" y="-7.5" width="9" height="15" rx="4.5" transform="skewX(-16)"/></g>)}</svg></div>, document.body);
}
