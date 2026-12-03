import { useEffect, useRef } from "react";
import { drawBackgroundObjects } from "../../features/replay/backgroundObjects";
import { palette } from "../../features/replay/render";
import type { StoryId } from "../../features/replay/types";
import { useHorizontalDragScroll } from "../../components/library/useHorizontalDragScroll";
import "./replay-shelf.css";

export type HomeReplayTarget = "overview" | "songs" | "insights";
const cards: { target: HomeReplayTarget; scene: StoryId; title: string; caption: string }[] = [
  { target: "overview", scene: "intro", title: "Your\nReplay", caption: "Your story in music." },
  { target: "songs", scene: "tracks", title: "Your top\nsongs", caption: "The songs you keep coming back to." },
  { target: "insights", scene: "habits", title: "Your\nrhythm", caption: "Discover your listening patterns." },
];
function ReplayCover({ scene }: { scene: StoryId }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    // Use the real story artwork as a static cover, with no offscreen animation loop.
    context.save(); context.scale(1, 540 / 960);
    drawBackgroundObjects(context, scene, 2, palette, true);
    context.restore();
  }, [scene]);
  return <canvas ref={canvas} width={540} height={540} aria-hidden="true" />;
}
export function HomeReplayShelf({ onOpen }: { onOpen: (target: HomeReplayTarget) => void }) {
  const drag = useHorizontalDragScroll();
  return (
    <section className="home-replay-shelf" aria-labelledby="home-replay-title">
      <header className="home-replay-heading">
        <img src="/michoplay-logo.svg" alt="" />
        <h2 id="home-replay-title">Your Replay</h2>
      </header>
      <div className="home-replay-cards" ref={drag.scrollRef}
        onPointerDown={drag.onPointerDown} onPointerMove={drag.onPointerMove}
        onPointerUp={drag.onPointerUp} onPointerCancel={drag.onPointerCancel}
        onClickCapture={drag.onClickCapture}>
        {cards.map(card => (
          <button key={card.target} className={`home-replay-card cover-${card.target}`}
            onClick={() => onOpen(card.target)}>
            <span className="home-replay-cover">
              <ReplayCover scene={card.scene} />
              <img src="/michoplay-logo.svg" alt="" draggable={false} />
              <strong>{card.title}</strong>
            </span>
            <span className="home-replay-caption">{card.caption}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
