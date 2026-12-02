import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  ImageDown,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  X,
} from "lucide-react";
import { drawStory, storyDescription } from "./render";
import type { ArtworkMap } from "./render";
import {
  exportCard,
  exportVideo,
  loadArtwork,
  supportedVideoType,
} from "./export";
import { saveReplay } from "./service";
import type { ReplaySnapshot } from "./types";
import { useReducedMotion } from "./useReducedMotion";

export function StoryPlayer({
  data,
  onClose,
}: {
  data: ReplaySnapshot;
  onClose: () => void;
}) {
  const sharePanel = useRef<HTMLElement>(null);
  const dialog = useRef<HTMLDialogElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    elapsed = useRef(0),
    previousTime = useRef(0),
    progressBars = useRef<(HTMLSpanElement | null)[]>([]),
    images = useRef<ArtworkMap>(new Map()),
    abort = useRef<AbortController | null>(null),
    hold = useRef<{ x: number; y: number; time: number } | null>(null);
  const [index, setIndex] = useState(() =>
      Math.max(
        0,
        data.stories.findIndex((story) => story.id === data.initialStory),
      ),
    ),
    [paused, setPaused] = useState(false),
    [holding, setHolding] = useState(false),
    [hidden, setHidden] = useState(document.hidden),
    [finished, setFinished] = useState(false),
    [ready, setReady] = useState(false),
    [exporting, setExporting] = useState(false),
    [progress, setProgress] = useState(0),
    [notice, setNotice] = useState(""),
    [scope, setScope] = useState<"all" | "current">("all");
  const reduce = useReducedMotion();
  const story = data.stories[index];
  const stopped =
    paused || holding || hidden || exporting || finished || !ready;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    canvas.current?.focus({ preventScroll: true });
    const onVisibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      abort.current?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
      before?.focus();
    };
  }, []);
  useEffect(() => {
    let active = true;
    void loadArtwork(data).then((art) => {
      if (active) {
        images.current = art;
        setReady(true);
      }
    });
    return () => {
      active = false;
    };
  }, [data]);
  useEffect(() => {
    elapsed.current = 0;
    previousTime.current = 0;
    setFinished(false);
  }, [index]);
  useEffect(() => {
    let frame = 0;
    previousTime.current = 0;
    function tick(now: number) {
      const delta = previousTime.current
        ? Math.min(100, now - previousTime.current)
        : 0;
      previousTime.current = now;
      if (!stopped && !reduce) elapsed.current += delta;
      if (canvas.current)
        drawStory(
          canvas.current,
          data,
          story,
          reduce ? 2000 : elapsed.current,
          images.current,
          reduce,
        );
      progressBars.current.forEach((bar, i) => {
        if (bar)
          bar.style.transform = `scaleX(${i < index ? 1 : i > index ? 0 : Math.min(1, elapsed.current / story.duration)})`;
      });
      if (!stopped && !reduce && elapsed.current >= story.duration) {
        if (index < data.stories.length - 1) setIndex((i) => i + 1);
        else setFinished(true);
        return;
      }
      if (!stopped && !reduce) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [data, index, story, stopped, reduce]);
  function move(delta: number) {
    if (exporting) return;
    setIndex((i) => Math.max(0, Math.min(data.stories.length - 1, i + delta)));
  }
  async function share(video: boolean) {
    if (exporting) return;
    const controller = new AbortController();
    abort.current = controller;
    setExporting(true);
    setProgress(0);
    setNotice("");
    try {
      const blob = video
        ? await exportVideo(
            data,
            scope === "all" ? data.stories : [story],
            images.current,
            controller.signal,
            setProgress,
            reduce,
          )
        : await exportCard(
            data,
            data.stories.find((s) => s.id === "summary") ?? story,
            images.current,
          );
      if (controller.signal.aborted) return;
      setProgress(1);
      const saved = await saveReplay(
        blob,
        video ? (blob.type.startsWith("video/mp4") ? "mp4" : "webm") : "png",
      );
      setNotice(saved ? "Replay saved." : "Save cancelled.");
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.name === "AbortError"
            ? "Export cancelled."
            : error.message
          : typeof error === "string"
            ? error
            : "Replay couldn’t be saved. Please try again.",
      );
    } finally {
      setExporting(false);
      abort.current = null;
    }
  }
  const close = () => {
    abort.current?.abort();
    onClose();
  };
  return createPortal(
    <dialog
      ref={dialog}
      className="replay-dialog"
      aria-label="MichoPlay Replay story player"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if ((event.target as HTMLElement).closest("select,input")) return;
        if (event.key === "ArrowRight") {
          event.preventDefault();
          move(1);
        }
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          move(-1);
        }
        if (
          event.key === " " &&
          !(event.target as HTMLElement).closest("button,a,select,input")
        ) {
          event.preventDefault();
          setPaused((v) => !v);
        }
      }}
    >
      <div className="replay-player-layout">
        <div className="replay-player-stage">
          <canvas
            ref={canvas}
            tabIndex={0}
            width={1080}
            height={1920}
            role="img"
            aria-label={storyDescription(story, data)}
            onPointerDown={(event) => {
              if (exporting) return;
              hold.current = {
                x: event.clientX,
                y: event.clientY,
                time: performance.now(),
              };
              event.currentTarget.setPointerCapture(event.pointerId);
              setHolding(true);
            }}
            onPointerUp={(event) => {
              const start = hold.current;
              hold.current = null;
              setHolding(false);
              if (!start || exporting) return;
              const dx = event.clientX - start.x,
                dy = event.clientY - start.y;
              if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
                move(dx < 0 ? 1 : -1);
              } else if (
                performance.now() - start.time < 250 &&
                Math.abs(dx) < 15 &&
                Math.abs(dy) < 15
              ) {
                const rect = event.currentTarget.getBoundingClientRect();
                move(event.clientX - rect.left < rect.width * 0.35 ? -1 : 1);
              }
            }}
            onPointerCancel={() => {
              hold.current = null;
              setHolding(false);
            }}
          />
          <div
            className="replay-progress"
            aria-label={`Story ${index + 1} of ${data.stories.length}`}
          >
            {data.stories.map((item, i) => (
              <button
                key={item.id}
                aria-label={`Go to ${item.title}`}
                aria-current={i === index ? "step" : undefined}
                disabled={exporting}
                onClick={() => setIndex(i)}
              >
                <span
                  ref={(el) => {
                    progressBars.current[i] = el;
                  }}
                />
              </button>
            ))}
          </div>
          <div className="replay-player-top">
            <button aria-label="Close Replay" onClick={close}>
              <ArrowLeft size={21} />
            </button>
            <span>
              {index + 1} / {data.stories.length}
            </span>
            <button
              aria-label="Replay export options"
              onClick={() =>
                sharePanel.current?.scrollIntoView({
                  behavior: reduce ? "auto" : "smooth",
                  block: "start",
                })
              }
            >
              <Download size={19} />
            </button>
            <button
              aria-label={paused ? "Resume stories" : "Pause stories"}
              onClick={() => setPaused((v) => !v)}
            >
              {paused ? <Play size={19} /> : <Pause size={19} />}
            </button>
          </div>
          {!ready && (
            <div className="replay-player-overlay">Preparing your artwork…</div>
          )}
          {finished && (
            <div className="replay-end">
              <button
                onClick={() => {
                  elapsed.current = 0;
                  setFinished(false);
                  setIndex(0);
                }}
              >
                <RotateCcw size={17} />
                Play it again
              </button>
            </div>
          )}
          <div className="replay-player-controls">
            <button
              aria-label="Previous story"
              disabled={index === 0 || exporting}
              onClick={() => move(-1)}
            >
              <ChevronLeft />
            </button>
            <span>{story.title}</span>
            <button
              aria-label="Next story"
              disabled={index === data.stories.length - 1 || exporting}
              onClick={() => move(1)}
            >
              <ChevronRight />
            </button>
          </div>
        </div>
        <aside ref={sharePanel} className="replay-share-panel">
          <div className="replay-share-header">
            <span className="replay-wordmark">
              Replay<span>↻</span>
            </span>
            <button
              aria-label="Close Replay"
              className="icon-button"
              onClick={close}
            >
              <X size={21} />
            </button>
          </div>
          <h2>A story worth keeping.</h2>
          <p>Save your Replay and take the feeling with you.</p>
          <label className="replay-export-scope">
            Video includes
            <select
              value={scope}
              disabled={exporting}
              onChange={(event) =>
                setScope(event.target.value as "all" | "current")
              }
            >
              <option value="all">All {data.stories.length} stories</option>
              <option value="current">This story</option>
            </select>
          </label>
          <button
            className="replay-button primary"
            disabled={!ready || exporting || !supportedVideoType()}
            onClick={() => void share(true)}
          >
            <Download size={18} />
            Export video
          </button>
          {!supportedVideoType() && (
            <small>
              Video recording is unavailable in this WebView. You can still save
              an image.
            </small>
          )}
          <button
            className="replay-button secondary"
            disabled={!ready || exporting}
            onClick={() => void share(false)}
          >
            <ImageDown size={18} />
            Save summary image
          </button>
          {exporting && (
            <div className="replay-export-status">
              <progress
                max={1}
                value={progress}
                aria-label="Rendering Replay video"
              />
              <span>
                {progress < 1
                  ? `Creating your Replay… ${Math.round(progress * 100)}%`
                  : "Preparing your file…"}
              </span>
              <button
                disabled={progress >= 1}
                onClick={() => abort.current?.abort()}
              >
                Cancel export
              </button>
            </div>
          )}
          <p className="replay-notice" role="status">
            {notice}
          </p>
          <div className="replay-export-details">
            <span>1080 × 1920</span>
            <span>Saved on your device</span>
            <span>
              Silent video •{" "}
              {Math.round(
                (scope === "all"
                  ? data.stories.reduce((sum, s) => sum + s.duration, 0)
                  : story.duration) / 1000,
              )}{" "}
              seconds
            </span>
          </div>
          <p className="replay-player-hint">
            Tap to move. Hold to pause. Swipe or use the arrow keys.
            {reduce ? " Reduced motion is on; advance stories manually." : ""}
          </p>
          <button
            className="replay-fullscreen"
            onClick={() => {
              if (document.fullscreenElement)
                void document
                  .exitFullscreen()
                  .catch(() => setNotice("Fullscreen is unavailable."));
              else
                void dialog.current
                  ?.requestFullscreen?.()
                  .catch(() => setNotice("Fullscreen is unavailable."));
            }}
          >
            <Maximize2 size={15} />
            Fullscreen
          </button>
        </aside>
      </div>
    </dialog>,
    document.body,
  );
}
