import { useEffect } from "react";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Keeps the face in the actual button, which is reliable in Tauri/WebKit and at every zoom level. */
export function EyePauseTracker({ active }: { active: boolean }) {
  useEffect(() => {
    const button = document.querySelector<HTMLElement>(".player-bar .play-button");
    if (!button || !active) return;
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
      turn.vx += ((turn.tx - turn.x) * .064 - turn.vx * .175) * dt;
      turn.vy += ((turn.ty - turn.y) * .064 - turn.vy * .175) * dt;
      turn.x += turn.vx * dt;
      turn.y += turn.vy * dt;
      button.style.setProperty("--eye-look-x", `${clamp(turn.x, -.8, .8) * 2.1}px`);
      button.style.setProperty("--eye-look-y", `${clamp(turn.y, -.8, .8) * 1.8}px`);
      button.style.setProperty("--eye-squint", `${.9 + Math.abs(turn.x) * .1}`);
      frame = requestAnimationFrame(draw);
    };
    button.classList.add("eye-pause-ready");
    window.addEventListener("pointermove", aim, { passive: true });
    window.addEventListener("blur", rest);
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", aim);
      window.removeEventListener("blur", rest);
      button.classList.remove("eye-pause-ready");
      button.style.removeProperty("--eye-look-x");
      button.style.removeProperty("--eye-look-y");
      button.style.removeProperty("--eye-squint");
    };
  }, [active]);

  return null;
}
