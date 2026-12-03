import { useEffect } from "react";

const clamp = (value: number, lower: number, upper: number) =>
  Math.min(upper, Math.max(lower, value));

/**
 * A tiny direct-DOM spring is deliberate here: pointer coordinates update far
 * more often than React needs to render, and only the two pupil transforms are
 * touched each frame.
 */
export function EyePauseTracker({ active, fullMode }: { active: boolean; fullMode: boolean }) {
  useEffect(() => {
    if (!active) return;
    const targets = Array.from(
      document.querySelectorAll<HTMLElement>("[data-eye-pause]"),
    ).flatMap((glyph) => {
      const button = glyph.closest<HTMLButtonElement>("button");
      const pupils = Array.from(glyph.querySelectorAll<HTMLElement>(".eye-pause-pupil"));
      return button && pupils.length ? [{ button, pupils, x: 0, y: 0, vx: 0, vy: 0, targetX: 0, targetY: 0 }] : [];
    });
    if (!targets.length) return;

    let frame = 0;
    let previous = performance.now();
    const aim = (event: PointerEvent) => {
      for (const target of targets) {
        const rect = target.button.getBoundingClientRect();
        const dx = event.clientX - (rect.left + rect.width / 2);
        const dy = event.clientY - (rect.top + rect.height / 2);
        const distance = Math.hypot(dx, dy) || 1;
        // A close pointer still reaches the rim; distant pointers merely lock
        // the gaze there instead of making the pupils leave the face.
        const reach = Math.min(1, distance / Math.max(16, rect.width * 0.38));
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
        target.vx += ((target.targetX - target.x) * 0.34 - target.vx * 0.24) * dt;
        target.vy += ((target.targetY - target.y) * 0.34 - target.vy * 0.24) * dt;
        target.x += target.vx * dt;
        target.y += target.vy * dt;
        const x = clamp(target.x, -1, 1);
        const y = clamp(target.y, -1, 1);
        for (const pupil of target.pupils) {
          pupil.style.transform = `translate3d(${x * 4.8}px, ${y * 4.8}px, 0) scaleY(${0.9 + Math.abs(x) * 0.1})`;
        }
      }
      frame = requestAnimationFrame(draw);
    };

    window.addEventListener("pointermove", aim, { passive: true });
    window.addEventListener("blur", reset);
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", aim);
      window.removeEventListener("blur", reset);
      for (const target of targets) {
        for (const pupil of target.pupils) pupil.style.removeProperty("transform");
      }
    };
  }, [active, fullMode]);

  return null;
}
