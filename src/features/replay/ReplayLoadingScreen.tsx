import { useEffect, useRef } from "react";
import { drawBackgroundObjects } from "./backgroundObjects";
import { palette } from "./render";

export function ReplayLoadingScreen({ status, reduced, onContinue }: { status: string; reduced: boolean; onContinue: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const surface = canvas.current;
    if (!surface) return;
    const context = surface.getContext("2d");
    if (!context) return;
    const bounds = surface.getBoundingClientRect();
    surface.width = Math.max(270, Math.min(540, Math.round(bounds.width)));
    surface.height = Math.round(surface.width * 16 / 9);
    let frame = 0, lastPaint = -Infinity;
    const started = performance.now();
    const paint = (now: number) => {
      if (now - lastPaint >= 1000 / 30) {
        context.save(); context.scale(surface.width / 540, surface.height / 960);
        drawBackgroundObjects(context, "intro", (now - started) / 1000, palette, reduced);
        context.restore(); lastPaint = now;
      }
      if (!reduced && !document.hidden) frame = requestAnimationFrame(paint);
    };
    const visibility = () => {
      cancelAnimationFrame(frame);
      if (!document.hidden) frame = requestAnimationFrame(paint);
    };
    document.addEventListener("visibilitychange", visibility);
    frame = requestAnimationFrame(paint);
    return () => { cancelAnimationFrame(frame); document.removeEventListener("visibilitychange", visibility); };
  }, [reduced]);
  return (
    <section className="replay-loading-screen" aria-label="Preparing your Replay">
      <canvas ref={canvas} className="replay-loading-background" aria-hidden="true" />
      <div className="replay-loading-content">
        <div className="replay-loading-logo"><img src="/michoplay-logo.svg" alt="MichoPlay" /></div>
        <h2>Getting your<br /><span>Replay ready.</span></h2>
        <p>We’re bringing your music and<br />favorite moments together.</p>
        <div className="replay-loading-dots" aria-hidden="true"><i /><i /><i /></div>
        <p className="replay-loading-status" role="status">{status}</p>
        <button className="replay-loading-continue" onClick={onContinue}>Continue without music</button>
      </div>
    </section>
  );
}
