import { useEffect } from "react";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Keeps the face in the actual controls, which is reliable in Tauri/WebKit and at every zoom level. */
export function EyePauseTracker({ active, fullMode }: { active: boolean; fullMode: boolean }) {
  useEffect(() => {
    const buttons = [...document.querySelectorAll<HTMLElement>(".player-bar .play-button, .full-mode-play")];
    if (!buttons.length || !active) return;
    const turns = buttons.map((button) => ({ button, x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 }));
    let frame = 0;
    let previous = 0;
    const aim = (event: PointerEvent) => {
      turns.forEach((turn) => {
        const rect = turn.button.getBoundingClientRect();
        const dx = event.clientX - (rect.left + rect.width / 2);
        const dy = event.clientY - (rect.top + rect.height / 2);
        const distance = Math.hypot(dx, dy) || 1;
        const strength = Math.min(.82, Math.tanh(distance / 100) * .9);
        turn.tx = dx / distance * strength;
        turn.ty = dy / distance * strength;
      });
    };
    const rest = () => turns.forEach((turn) => { turn.tx = 0; turn.ty = 0; });
    const draw = (now: number) => {
      const dt = previous ? Math.min(2.5, (now - previous) / 16.67) : 1;
      previous = now;
      turns.forEach((turn) => {
        turn.vx += ((turn.tx - turn.x) * .16 - turn.vx * .28) * dt;
        turn.vy += ((turn.ty - turn.y) * .16 - turn.vy * .28) * dt;
        turn.x += turn.vx * dt;
        turn.y += turn.vy * dt;
        turn.button.style.setProperty("--eye-look-x", `${clamp(turn.x, -.85, .85) * 3.2}px`);
        turn.button.style.setProperty("--eye-look-y", `${clamp(turn.y, -.85, .85) * 2.6}px`);
        turn.button.style.setProperty("--eye-squint", `${.9 + Math.abs(turn.x) * .1}`);
      });
      frame = requestAnimationFrame(draw);
    };
    buttons.forEach((button) => button.classList.add("eye-pause-ready"));
    window.addEventListener("pointermove", aim, { passive: true });
    window.addEventListener("blur", rest);
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", aim);
      window.removeEventListener("blur", rest);
      buttons.forEach((button) => {
        button.classList.remove("eye-pause-ready");
        button.style.removeProperty("--eye-look-x");
        button.style.removeProperty("--eye-look-y");
        button.style.removeProperty("--eye-squint");
      });
    };
  }, [active, fullMode]);

  return null;
}
