import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  Share2,
  ChevronLeft,
  ChevronRight,
  Download,
  ImageDown,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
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
import type { ReplaySnapshot, StoryId } from "./types";
import type { ReplayAudio } from "./audio";
import { minutes, number } from "./model";
import { useReducedMotion } from "./useReducedMotion";
import { ReplayLoadingScreen } from "./ReplayLoadingScreen";
import "./replay.css";
const ReplayShareSheet = lazy(() => import("./ReplayShareSheet"));
const STORY_END_HOLD_MS = 2500;

export function StoryPlayer({
  data,
  audio,
  onClose,
  initialStory = "intro",
}: {
  data: ReplaySnapshot;
  audio: ReplayAudio;
  onClose: () => void;
  initialStory?: StoryId;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    backdropCanvas = useRef<HTMLCanvasElement>(null),
    elapsed = useRef(0),
    previousTime = useRef(0),
    progressBars = useRef<(HTMLSpanElement | null)[]>([]),
    images = useRef<ArtworkMap>(new Map()),
    abort = useRef<AbortController | null>(null),
    hold = useRef<{ x: number; y: number; time: number } | null>(null),
    disposeTimer = useRef(0),
    firstExport = useRef<HTMLButtonElement>(null),
    artworkTask = useRef<Promise<ArtworkMap>>(Promise.resolve(new Map())),
    lastWheel = useRef(0),
    finaleTouchY = useRef<number | null>(null),
    dragMotion = useRef<{ y: number; at: number; velocity: number }>({ y: 0, at: 0, velocity: 0 }),
    dragAnimation = useRef<Animation | null>(null);
  const [index, setIndex] = useState(() => Math.max(0, data.stories.findIndex(item => item.id === initialStory))),
    [paused, setPaused] = useState(false),
    [muted, setMuted] = useState(false),
    [holding, setHolding] = useState(false),
    [hidden, setHidden] = useState(document.hidden),
    [finished, setFinished] = useState(false),
    [ready, setReady] = useState(false),
    [artRevision, setArtRevision] = useState(0),
    [firstPlayable, setFirstPlayable] = useState<number | undefined>(undefined),
    [surfaceRevision, setSurfaceRevision] = useState(0),
    [audioRunning, setAudioRunning] = useState(audio.context?.state === "running"),
    [exporting, setExporting] = useState(false),
    [progress, setProgress] = useState(0),
    [notice, setNotice] = useState(""),
    [scope, setScope] = useState<"all" | "current">("all"),
    [withMusic, setWithMusic] = useState(Boolean(data.soundtrack?.length)),
    [shareOpen, setShareOpen] = useState(false),
    [mobile, setMobile] = useState(() => matchMedia("(max-width: 700px)").matches || /android/i.test(navigator.userAgent));
  const reduce = useReducedMotion(),
    story = data.stories[index],
    cue = useMemo(() => audio.trackFor(data, story, index) ??
      data.soundtrack?.[index % (data.soundtrack.length || 1)], [audio, data, story, index, ready, firstPlayable]);
  const stopped =
    paused || holding || hidden || exporting || shareOpen || finished || !ready ||
    (audio.available.length > 0 && !audioRunning && !muted);
  useEffect(() => {
    const query = matchMedia("(max-width: 700px)");
    const update = () => setMobile(query.matches || /android/i.test(navigator.userAgent));
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    const context = audio.context;
    if (!context) return;
    const update = () => setAudioRunning(context.state === "running");
    context.addEventListener("statechange", update);
    update();
    return () => context.removeEventListener("statechange", update);
  }, [audio]);
  useEffect(() => {
    clearTimeout(disposeTimer.current);
    const before = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    canvas.current?.focus({ preventScroll: true });
    const visibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      abort.current?.abort();
      dragAnimation.current?.cancel();
      audio.pause();
      disposeTimer.current = window.setTimeout(() => audio.dispose(), 0);
      document.removeEventListener("visibilitychange", visibility);
      before?.focus();
    };
  }, [audio]);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const resize = () => {
      const bounds = element.getBoundingClientRect();
      // Keep preview work proportional to its display size. Export retains 1080 × 1920.
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      const width = Math.max(270, Math.min(810, Math.round(bounds.width * ratio)));
      const height = Math.round(width * 16 / 9);
      if (element.width !== width || element.height !== height) {
        element.width = width; element.height = height;
        setSurfaceRevision(value => value + 1);
      }
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element); resize();
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    let active = true;
    // Artwork is optional for starting the story; late images repaint without resetting time.
    const assets = loadArtwork(data, art => {
      if (active) { images.current = art; setArtRevision(value => value + 1); }
    }).catch(() => images.current);
    artworkTask.current = assets;
    const prepared = () => {
      if (!active) return;
      if (audio.available.length) {
        setFirstPlayable(audio.available[0].id);
        setReady(true);
      }
    };
    const unsubscribe = audio.subscribe(prepared);
    prepared();
    void audio.prepare(data.soundtrack ?? []).then(() => {
      if (!active) return;
      setReady(true);
      if (data.soundtrack?.length && !audio.available.length)
        setNotice(audio.failure ? `Replay couldn’t play a local song: ${audio.failure}` : "Music is unavailable. Your story can continue without sound.");
      else if (audio.available.length && audio.context?.state !== "running")
        setNotice("Tap Start music to begin your Replay.");
      else if (audio.handoffFailed)
        setNotice("Replay is playing, but the main player couldn’t be paused.");
    }).catch(() => {
      if (active) { setReady(true); setNotice("Music couldn’t be prepared. Your story can continue without sound."); }
    });
    return () => { active = false; unsubscribe(); };
  }, [data, audio]);
  useEffect(() => {
    elapsed.current = 0;
    previousTime.current = 0;
  }, [index]);
  useEffect(() => {
    if (stopped || muted) audio.pause();
    else audio.play(data, story, index, elapsed.current, cue);
    return () => audio.pause(0.18);
  }, [audio, data, story, index, stopped, muted, cue]);
  useEffect(() => {
    if (finished) firstExport.current?.focus({ preventScroll: true });
  }, [finished]);
  useEffect(() => {
    let frame = 0;
    let lastPaint = -Infinity;
    previousTime.current = 0;
    function tick(now: number) {
      const delta = previousTime.current
        ? Math.max(0, now - previousTime.current)
        : 0;
      previousTime.current = now;
      if (!stopped)
        elapsed.current = reduce
          ? Math.min(story.duration, elapsed.current + delta)
          : elapsed.current + delta;
      if (canvas.current && (now - lastPaint >= 1000 / 30 || stopped)) {
        lastPaint = now;
        drawStory(
          canvas.current,
          data,
          story,
          reduce ? 2000 : elapsed.current,
          images.current,
          reduce,
        );
        const backdropContext = backdropCanvas.current?.getContext("2d");
        if (backdropContext && canvas.current)
          backdropContext.drawImage(canvas.current, 0, 0, backdropCanvas.current!.width, backdropCanvas.current!.height);
      }
      progressBars.current.forEach((bar, i) => {
        if (bar)
          bar.style.transform = `scaleX(${i < index ? 1 : i > index ? 0 : Math.min(1, elapsed.current / (story.duration + (reduce ? 0 : STORY_END_HOLD_MS)))})`;
      });
      if (!stopped && !reduce && elapsed.current >= story.duration + STORY_END_HOLD_MS) {
        if (index < data.stories.length - 1) move(1);
        else setFinished(true);
        return;
      }
      if (!stopped && (!reduce || elapsed.current < story.duration))
        frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [data, index, story, stopped, reduce, cue, artRevision, surfaceRevision]);
  function settleDrag(offset: number, velocity = 0, duration = 1.15) {
    const stage = canvas.current?.parentElement;
    if (!stage) return;
    dragAnimation.current?.cancel(); stage.style.transform = "";
    if (reduce || Math.abs(offset) < .5) return;
    const frames: Keyframe[] = Array.from({ length: 40 }, (_, i) => {
      const seconds = i / 39 * duration, frequency = 10;
      const y = (offset + (velocity + frequency * offset) * seconds) * Math.exp(-frequency * seconds);
      return { transform: `translateY(${i === 39 ? 0 : y}px)` };
    });
    dragAnimation.current = stage.animate(frames, { duration: duration * 1000, easing: "linear" });
  }
  function move(delta: number) {
    if (exporting || shareOpen || finished) return;
    if (index === data.stories.length - 1 && delta > 0) {
      setFinished(true);
      return;
    }
    const next = Math.max(0, Math.min(data.stories.length - 1, index + delta));
    if (next !== index) settleDrag(delta > 0 ? window.innerHeight * .32 : -window.innerHeight * .32);
    setIndex(next);
  }
  function again() {
    elapsed.current = 0;
    setIndex(0);
    setFinished(false);
    setPaused(false);
    setNotice("");
  }
  function backFromExport() {
    elapsed.current = 0;
    previousTime.current = 0;
    setFinished(false);
  }
  async function toggleSound() {
    try {
      await audio.unlock();
      setNotice("");
      setMuted((value) => !value);
    } catch {
      setNotice("Sound couldn’t be started. Try again.");
    }
  }
  async function share(video: boolean) {
    if (exporting) return;
    const controller = new AbortController();
    abort.current = controller;
    setExporting(true);
    setProgress(0);
    setNotice("");
    try {
      await audio.unlock();
      const blob = video
        ? await exportVideo(
            data,
            scope === "all" ? data.stories : [story],
            images.current,
            controller.signal,
            setProgress,
            reduce,
            withMusic ? audio : undefined,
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
    audio.pause();
    onClose();
  };
  return createPortal(
    <dialog
      ref={dialog}
      className={`replay-dialog${finished ? " is-finished" : ""}${stopped ? " is-stopped" : ""}${mobile ? " is-mobile-story" : ""}`}
      aria-label="MichoPlay Replay story player"
      onCancel={(event) => {
        event.preventDefault();
        if (shareOpen) setShareOpen(false);
        else close();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (shareOpen) return;
        if ((event.target as HTMLElement).closest("select,input")) return;
        if (event.key === "ArrowRight" || (mobile && event.key === "ArrowDown")) {
          event.preventDefault();
          move(1);
        }
        if (event.key === "ArrowLeft" || (mobile && event.key === "ArrowUp")) {
          event.preventDefault();
          move(-1);
        }
        if (
          event.key === " " &&
          !(event.target as HTMLElement).closest("button,a")
        ) {
          event.preventDefault();
          setPaused((value) => !value);
        }
      }}
    >
      <canvas ref={backdropCanvas} className="replay-full-background" width={1080} height={1920} aria-hidden="true" />
      <div className="replay-immersive-glow" aria-hidden="true" />
      <div className="replay-player-shell">
        <header className="replay-player-toolbar">
          <button aria-label="Close Replay" onClick={close}>
            <ArrowLeft size={22} />
          </button>
          <div>
            <button
              aria-label={muted ? "Unmute Replay" : "Mute Replay"}
              aria-pressed={muted}
              onClick={() => void toggleSound()}
              disabled={!ready || !audio.available.length}
            >
              {muted ? <VolumeX size={21} /> : <Volume2 size={21} />}
            </button>
            {ready && !finished && (
              <button
                aria-label={paused ? "Resume stories" : "Pause stories"}
                onClick={() => setPaused((value) => !value)}
              >
                {paused ? <Play size={21} /> : <Pause size={21} />}
              </button>
            )}
          </div>
        </header>
        <div className="replay-player-stage" hidden={finished}>
          <canvas
            ref={canvas}
            tabIndex={0}
            width={1080}
            height={1920}
            role="img"
            aria-label={`${storyDescription(story, data)}${cue ? ` Music: ${cue.title} by ${cue.artist}.` : ""}`}
            title={cue ? `${cue.title} — ${cue.artist}` : undefined}
            onWheel={event => {
              if (!mobile || Math.abs(event.deltaY) < 30 || performance.now() - lastWheel.current < 600) return;
              lastWheel.current = performance.now(); move(event.deltaY > 0 ? 1 : -1);
            }}
            onPointerDown={(event) => {
              if (exporting) return;
              dragAnimation.current?.cancel();
              dragMotion.current = { y: event.clientY, at: performance.now(), velocity: 0 };
              hold.current = {
                x: event.clientX,
                y: event.clientY,
                time: performance.now(),
              };
              event.currentTarget.setPointerCapture(event.pointerId);
              setHolding(true);
            }}
            onPointerMove={event => {
              const start = hold.current;
              if (!mobile || !start || exporting || shareOpen) return;
              const dy = event.clientY - start.y, dx = event.clientX - start.x;
              const now = performance.now(), last = dragMotion.current;
              dragMotion.current = { y: event.clientY, at: now, velocity: (event.clientY - last.y) / Math.max(1, now - last.at) };
              if (Math.abs(dy) < 8 || Math.abs(dy) < Math.abs(dx)) return;
              const boundary = (index === 0 && dy > 0);
              const stage = event.currentTarget.parentElement;
              if (stage) stage.style.transform = `translateY(${dy * (boundary ? .2 : 1)}px)`;
            }}
            onPointerUp={(event) => {
              const start = hold.current;
              hold.current = null;
              setHolding(false);
              if (!start || exporting) return;
              const dx = event.clientX - start.x,
                dy = event.clientY - start.y;
              if (mobile && (Math.abs(dy) > 45 || (Math.abs(dy) > 15 && Math.abs(dragMotion.current.velocity) > .6)) && Math.abs(dy) > Math.abs(dx)) {
                if (index === 0 && dy > 0) settleDrag(dy * .2);
                else { settleDrag(0); move(dy < 0 ? 1 : -1); }
              }
              else if (mobile && Math.abs(dy) >= 15) settleDrag(dy, dragMotion.current.velocity * 1000);
              else if (!mobile && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy))
                move(dx < 0 ? 1 : -1);
              else if (
                performance.now() - start.time < 250 &&
                Math.abs(dx) < 15 &&
                Math.abs(dy) < 15
              ) {
                const rect = event.currentTarget.getBoundingClientRect();
                move(mobile ? (event.clientY - rect.top < rect.height * .3 ? -1 : 1) : (event.clientX - rect.left < rect.width * .35 ? -1 : 1));
              }
            }}
            onPointerCancel={() => {
              hold.current = null;
              settleDrag(0);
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
          {!ready && (
            <ReplayLoadingScreen reduced={reduce} onContinue={() => {
              setMuted(true); setReady(true); setNotice("Music muted. You can turn it on when it’s ready.");
            }} />
          )}
          {ready && <button className="replay-story-share" onClick={() => setShareOpen(true)} disabled={exporting}><Share2 size={17} />Share</button>}
          {mobile && ready && <span className="replay-swipe-hint">Swipe up for more</span>}
          <nav className="replay-player-controls" aria-label="Story navigation">
            <button
              aria-label="Previous story"
              disabled={index === 0}
              onClick={() => move(-1)}
            >
              {mobile ? <ArrowUp size={22} /> : <ChevronLeft size={22} />}
            </button>
            <button
              aria-label={
                index === data.stories.length - 1
                  ? "Finish Replay"
                  : "Next story"
              }
              onClick={() => move(1)}
            >
              {mobile ? <ArrowDown size={24} /> : <ChevronRight size={22} />}
            </button>
          </nav>
        </div>
        {finished && (
          <div className="replay-finale-stack">
          <div className="replay-finale-brand"><img src="/michoplay-logo.svg" alt="" /><span>MichoPlay</span></div>
          <section className="replay-finale" aria-label="Save your Replay"
            onWheel={event => {
              if (event.deltaY < -24 && !exporting && !shareOpen) {
                event.preventDefault();
                backFromExport();
              }
            }}
            onPointerDown={event => {
              finaleTouchY.current = event.target instanceof HTMLElement && event.target.closest("button, input, select")
                ? null
                : event.clientY;
              if (finaleTouchY.current !== null && event.pointerType === "touch")
                event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerUp={event => {
              const start = finaleTouchY.current;
              finaleTouchY.current = null;
              if (start !== null && start - event.clientY > 45 && !exporting && !shareOpen)
                backFromExport();
            }}
            onPointerCancel={() => { finaleTouchY.current = null; }}
            onTouchStart={event => {
              finaleTouchY.current = event.target instanceof HTMLElement && event.target.closest("button, input, select")
                ? null
                : event.touches[0]?.clientY ?? null;
            }}
            onTouchEnd={event => {
              const start = finaleTouchY.current;
              finaleTouchY.current = null;
              if (start !== null && start - (event.changedTouches[0]?.clientY ?? start) > 50 && !exporting && !shareOpen)
                backFromExport();
            }}>
            <div className="replay-finale-stats">
              <div>
                <strong>{number(minutes(data.recap))}</strong>
                <span>minutes</span>
              </div>
              <div>
                <strong>{number(data.recap.uniqueTracks)}</strong>
                <span>songs</span>
              </div>
              <div>
                <strong>{number(data.recap.uniqueArtists)}</strong>
                <span>artists</span>
              </div>
            </div>
            <select
              className="replay-export-select"
              aria-label="Video includes"
              value={scope}
              disabled={exporting}
              onChange={(event) =>
                setScope(event.target.value as "all" | "current")
              }
            >
              <option value="all">Full Replay</option>
              <option value="current">Last story</option>
            </select>
            {Boolean(data.soundtrack?.length) && (
              <label className="replay-music-toggle">
                <input
                  type="checkbox"
                  checked={withMusic}
                  disabled={exporting}
                  onChange={(event) => setWithMusic(event.target.checked)}
                />
                Include music
              </label>
            )}
            <button className="replay-button secondary" onClick={() => setShareOpen(true)} disabled={!ready || exporting}><Share2 size={18} />Share summary</button>
            <button
              ref={firstExport}
              className="replay-button primary"
              disabled={
                !ready ||
                exporting ||
                !supportedVideoType(withMusic) ||
                (withMusic && !audio.available.length)
              }
              onClick={() => void share(true)}
            >
              <Download size={18} />
              Export video
            </button>
            {!supportedVideoType(withMusic) && (
              <p>
                Video recording is unavailable in this WebView. You can still
                save an image.
              </p>
            )}
            <button
              className="replay-button secondary"
              disabled={!ready || exporting}
              onClick={() => void share(false)}
            >
              <ImageDown size={18} />
              Save image
            </button>
            {exporting && (
              <div className="replay-export-status">
                <progress
                  max={1}
                  value={progress}
                  aria-label="Rendering Replay video"
                />
                <span>
                  {progress < 1 ? `${Math.round(progress * 100)}%` : "Saving…"}
                </span>
                <button
                  disabled={progress >= 1}
                  onClick={() => abort.current?.abort()}
                >
                  Cancel export
                </button>
              </div>
            )}
            <button
              className="replay-watch-again"
              disabled={exporting}
              onClick={again}
            >
              <RotateCcw size={17} />
              Watch again
            </button>
          </section>
          </div>
        )}
        {ready && audio.available.length > 0 && audio.context?.state !== "running" && (
          <button className="replay-button replay-start-music" onClick={async () => {
            try {
              await audio.unlock();
              setMuted(false);
              setNotice("");
              if (!stopped) audio.play(data, story, index, elapsed.current, cue);
            } catch { setNotice("Tap Start music again to enable audio."); }
          }}><Volume2 size={18} />Start music</button>
        )}
        {notice && <div className="replay-player-notice" role="status">
          <span>{notice}</span>
          <button aria-label="Dismiss message" onClick={() => setNotice("")}><X size={16} /></button>
        </div>}
      </div>
      {shareOpen && dialog.current && <Suspense fallback={<div className="replay-share-opening" role="status">Opening sharing…</div>}>
        <ReplayShareSheet data={data} story={finished ? data.stories.find(item => item.id === "summary") ?? story : story}
          artwork={artworkTask.current} container={dialog.current} onClose={() => setShareOpen(false)} />
      </Suspense>}
    </dialog>,
    document.body,
  );
}
