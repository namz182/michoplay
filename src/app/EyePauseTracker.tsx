import { useEffect } from "react";

const clamp = (value: number, lower: number, upper: number) =>
  Math.min(upper, Math.max(lower, value));

/** Retains the original pause-face renderer because it behaves consistently in Tauri WebKit. */
export function EyePauseTracker({ active, fullMode }: { active: boolean; fullMode: boolean }) {
  useEffect(() => {
    if (!active) return;
    const targets = Array.from(document.querySelectorAll<HTMLElement>(
      ".player-bar .play-button.is-playing, .full-mode-play",
    )).map((button) => ({ button, x: 0, y: 0, vx: 0, vy: 0, targetX: 0, targetY: 0 }));
    if (!targets.length) return;

    let frame = 0;
    let previous = performance.now();
    const aim = (event: PointerEvent) => {
      for (const target of targets) {
        const rect = target.button.getBoundingClientRect();
        const dx = event.clientX - (rect.left + rect.width / 2);
        const dy = event.clientY - (rect.top + rect.height / 2);
        const distance = Math.hypot(dx, dy) || 1;
        const reach = Math.min(1, Math.tanh(distance / 34) * 1.06);
        target.targetX = (dx / distance) * reach;
        target.targetY = (dy / distance) * reach;
      }
    };
    const reset = () => {
      for (const target of targets) {
        target.targetX = 0;
        target.targetY = 0;
      }
    };
    const draw = (now: number) => {
      const dt = Math.min(2, Math.max(0.4, (now - previous) / 16.667));
      previous = now;
      for (const target of targets) {
        target.vx += ((target.targetX - target.x) * 0.32 - target.vx * 0.27) * dt;
        target.vy += ((target.targetY - target.y) * 0.32 - target.vy * 0.27) * dt;
        target.x += target.vx * dt;
        target.y += target.vy * dt;
        target.button.style.setProperty("--eye-look-x", `${clamp(target.x, -1, 1) * 6.7}px`);
        target.button.style.setProperty("--eye-look-y", `${clamp(target.y, -1, 1) * 5}px`);
        target.button.style.setProperty("--eye-squint", `${0.9 + Math.abs(target.x) * 0.1}`);
      }
      frame = requestAnimationFrame(draw);
    };

    for (const target of targets) target.button.classList.add("eye-pause-ready");
    window.addEventListener("pointermove", aim, { passive: true });
    window.addEventListener("blur", reset);
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", aim);
      window.removeEventListener("blur", reset);
      for (const target of targets) {
        target.button.classList.remove("eye-pause-ready");
        target.button.style.removeProperty("--eye-look-x");
        target.button.style.removeProperty("--eye-look-y");
        target.button.style.removeProperty("--eye-squint");
      }
    };
  }, [active, fullMode]);

  return null;
}
