import { useEffect, useRef } from "react";
import { drawBackgroundObjects } from "../../features/replay/backgroundObjects";
import { palette } from "../../features/replay/render";
import type { StoryId } from "../../features/replay/types";
import { useHorizontalDragScroll } from "../../components/library/useHorizontalDragScroll";
import "./replay-shelf.css";

export type HomeReplayTarget = "overview" | "songs" | "insights";
const cards: { target: HomeReplayTarget; scene: StoryId; title: string }[] = [
  { target: "overview", scene: "intro", title: "Your\nReplay" },
  { target: "songs", scene: "tracks", title: "Your top\nsongs" },
  { target: "insights", scene: "habits", title: "Your\nrhythm" },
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
export function HomeReplayShelf({ onOpen, onOpenPage, pending }: { onOpen: (target: HomeReplayTarget) => void; onOpenPage: () => void; pending: boolean }) {
  const drag = useHorizontalDragScroll();
  return (
    <section className="home-replay-shelf" aria-labelledby="home-replay-title">
      <header className="home-replay-heading">
        <img className="home-replay-heading-logo" src="/michoplay-logo.svg" alt="MichoPlay" />
        <h2 id="home-replay-title">Your Replay</h2>
        <button className="home-replay-page-button home-shelf-action home-shelf-view-all" onClick={onOpenPage} aria-label="Show all Replay stories" title="Show all Replay stories">
          Show all
        </button>
      </header>
      <div className="home-replay-cards" ref={drag.scrollRef}
        onPointerDown={drag.onPointerDown} onPointerMove={drag.onPointerMove}
        onPointerUp={drag.onPointerUp} onPointerCancel={drag.onPointerCancel}
        onClickCapture={drag.onClickCapture}>
        {cards.map(card => (
          <button key={card.target} className={`home-replay-card cover-${card.target}`}
            disabled={pending} aria-label={`Watch ${card.title.replace("\n", " ")}`}
            onClick={() => onOpen(card.target)}>
            <span className="home-replay-cover">
              <ReplayCover scene={card.scene} />
              <img src="/michoplay-logo.svg" alt="" draggable={false} />
              <strong>{card.title}</strong>
            </span>
          </button>
        ))}
      </div>
      {pending && <div className="home-replay-loading" role="status">Opening your Replay…</div>}
    </section>
  );
}
