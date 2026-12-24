import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { Maximize2, Minus, MoreHorizontal, Plus, RotateCcw, Rows3, Search, Sparkles, Zap, X } from "lucide-react";
import { Cover } from "../../app/Artwork";
import { api, type LyricsData, type LyricsSearchResult, type Track } from "../../lib/api";

type LyricWord = { text: string; startMs: number; endMs: number };
type Line = { timeMs: number; endMs: number; text: string; words: LyricWord[]; speaker?: string };
type LyricsMode = "scroll" | "kinetic" | "assembly";

function timestampMs(minutes: string, seconds: string, fraction?: string) {
  const milliseconds = (fraction ?? "0").padEnd(3, "0").slice(0, 3);
  return (Number(minutes) * 60 + Number(seconds)) * 1000 + Number(milliseconds);
}

function parseLrc(text: string): Line[] {
  const lines: Line[] = [];
  for (const row of text.split(/\r?\n/)) {
    const matches = [...row.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    const timestampless = row.replace(/\[(?:\d{1,3}):(\d{2})(?:[.:]\d{1,3})?\]/g, "");
    const wordMatches = [...timestampless.matchAll(/<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>([^<]*)/g)];
    const words = wordMatches
      .map((match, index) => ({
        text: match[4].trim(),
        startMs: timestampMs(match[1], match[2], match[3]),
        endMs: wordMatches[index + 1]
          ? timestampMs(wordMatches[index + 1][1], wordMatches[index + 1][2], wordMatches[index + 1][3])
          : Number.MAX_SAFE_INTEGER,
      }))
      .filter((word) => word.text);
    const lyric = timestampless.replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, "").trim();
    for (const match of matches) {
      lines.push({ timeMs: timestampMs(match[1], match[2], match[3]), endMs: Number.MAX_SAFE_INTEGER, text: lyric, words });
    }
  }
  return lines
    .sort((a, b) => a.timeMs - b.timeMs)
    .map((line, index, all) => ({ ...line, endMs: all[index + 1]?.timeMs ?? Number.MAX_SAFE_INTEGER }));
}

// Stanzas hold line *indices*, and `phraseOfLine` maps back the other way, so
// locating the on-screen phrase is a lookup rather than a scan. Resolving it by
// object identity cost O(lines²) on every word boundary, which is what made the
// kinetic and assembly modes stutter on long lyrics.
function groupStanzas(lineCount: number, targetSize: number) {
  const stanzas: number[][] = [];
  for (let index = 0; index < lineCount; index += targetSize) {
    stanzas.push(Array.from({ length: Math.min(targetSize, lineCount - index) }, (_, offset) => index + offset));
  }
  if (stanzas.length > 1 && stanzas[stanzas.length - 1].length === 1) stanzas[stanzas.length - 2].push(...stanzas.pop()!);
  const phraseOfLine = new Int32Array(lineCount);
  stanzas.forEach((stanza, phraseIndex) => { for (const line of stanza) phraseOfLine[line] = phraseIndex; });
  return { stanzas, phraseOfLine };
}

function lineWords(line: Line, positionMs: number, offsetMs: number) {
  if (!line.words.length) return line.text || "♪";
  return line.words.map((word, index) => {
    const active = positionMs >= word.startMs + offsetMs && positionMs < word.endMs + offsetMs;
    const past = positionMs >= word.endMs + offsetMs;
    return <span className={active ? "active" : past ? "past" : ""} key={`${word.startMs}-${index}`}>{word.text}{index < line.words.length - 1 ? " " : ""}</span>;
  });
}

// The native player publishes its state on a conservative interval. Advance
// locally between snapshots so word timing remains smooth, then re-anchor to
// the native timestamp whenever it arrives or the user seeks.
//
// `boundaries` holds every timestamp that can change the highlight. Repainting
// only when playback crosses one keeps re-renders proportional to the lyrics
// instead of to the frame rate; the previous 32ms tick re-rendered every line
// and every word span ~31 times a second.
function useSmoothPlaybackPosition(
  positionMs: number,
  isPlaying: boolean,
  trackId: number,
  enabled: boolean,
  boundaries: number[],
) {
  const [smoothed, setSmoothed] = useState(positionMs);
  useEffect(() => {
    if (!enabled || !isPlaying) {
      setSmoothed(positionMs);
      return;
    }
    const anchor = performance.now();
    const nextBoundaryAfter = (time: number) =>
      boundaries.find((boundary) => boundary > time) ?? Number.POSITIVE_INFINITY;
    let next = nextBoundaryAfter(positionMs);
    let frame = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const current = positionMs + (now - anchor);
      if (current < next) return;
      next = nextBoundaryAfter(current);
      setSmoothed(Math.round(current));
    };
    setSmoothed(positionMs);
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [enabled, isPlaying, positionMs, trackId, boundaries]);
  return smoothed;
}

function durationLabel(seconds: number | null) {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "";
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

const LyricsLineList = memo(function LyricsLineList({
  lines,
  plainLines,
  active,
  trackId,
  displayOffsetMs,
  visible,
  onSeek,
}: {
  lines: Line[];
  plainLines: string[];
  active: number;
  trackId: number;
  displayOffsetMs: number;
  visible: boolean;
  onSeek?: (positionMs: number) => void;
}) {
  const activeRef = useRef<HTMLParagraphElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const previousActive = useRef<{ trackId: number; index: number } | null>(null);

  useEffect(() => {
    if (!visible) {
      previousActive.current = null;
      return;
    }
    if (!activeRef.current || !scrollRef.current) return;
    const activeLine = activeRef.current.getBoundingClientRect();
    const list = scrollRef.current;
    const listBounds = list.getBoundingClientRect();
    const lineTop = list.scrollTop + activeLine.top - listBounds.top;
    const target = lineTop - (list.clientHeight - activeLine.height) / 2;
    const previous = previousActive.current;
    previousActive.current = { trackId, index: active };
    const smooth = previous?.trackId === trackId && previous.index !== active &&
      Math.abs(previous.index - active) <= 3 && Math.abs(target - list.scrollTop) <= list.clientHeight &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.scrollTo({ top: target, behavior: smooth ? "smooth" : "auto" });
  }, [active, trackId, visible]);

  return <div ref={scrollRef} className="lyrics-scroll">
    {lines.length ? lines.map((line, index) => {
      const shortLine = (line.text || "♪").trim().length <= 11;
      return <p key={`${line.timeMs}-${index}`} ref={index === active ? activeRef : undefined} className={`lyrics-line ${shortLine ? "short" : ""} ${index === active ? "active" : index < active ? "past" : ""}`} role={onSeek ? "button" : undefined} tabIndex={onSeek ? 0 : undefined} onClick={onSeek ? () => onSeek(Math.max(0, line.timeMs + displayOffsetMs)) : undefined} onKeyDown={onSeek ? (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSeek(Math.max(0, line.timeMs + displayOffsetMs)); } } : undefined}>{line.text || "♪"}</p>;
    }) : plainLines.map((line, index) => <p className={line.trim().length <= 11 ? "short" : undefined} key={index}>{line}</p>)}
  </div>;
});

const KineticLyrics = memo(function KineticLyrics({
  lines, active, positionMs, displayOffsetMs,
}: {
  lines: Line[]; active: number; positionMs: number; displayOffsetMs: number;
}) {
  const { stanzas, phraseOfLine } = useMemo(() => groupStanzas(lines.length, 2), [lines.length]);
  const phraseIndex = active >= 0 ? phraseOfLine[active] : 0;
  const phrase = stanzas[phraseIndex] ?? [];

  return <div className="lyrics-presentation lyrics-kinetic" aria-live="polite">
    <article className="lyrics-kinetic-phrase" key={`${phraseIndex}-${lines[phrase[0]]?.timeMs ?? 0}`}>
      {phrase.map((lineIndex) => <p className={lineIndex === active ? "active" : ""} key={lineIndex}>
        {lineWords(lines[lineIndex], positionMs, displayOffsetMs)}
      </p>)}
    </article>
  </div>;
});

const AssemblyLyrics = memo(function AssemblyLyrics({
  lines, active, positionMs, displayOffsetMs,
}: {
  lines: Line[]; active: number; positionMs: number; displayOffsetMs: number;
}) {
  const { stanzas, phraseOfLine } = useMemo(() => groupStanzas(lines.length, 2), [lines.length]);
  const phraseIndex = active >= 0 ? phraseOfLine[active] : 0;
  const phrase = stanzas[phraseIndex] ?? [];

  return <div className="lyrics-presentation lyrics-assembly" aria-live="polite">
    <article className="lyrics-assembly-phrase" key={`${phraseIndex}-${lines[phrase[0]]?.timeMs ?? 0}`}>
      {phrase.map((lineIndex, phrasePosition) => {
        const line = lines[lineIndex];
        const words = line.words.length
          ? line.words
          : [{ text: line.text || "♪", startMs: line.timeMs, endMs: line.endMs }];
        return <p className={lineIndex === active ? "active" : lineIndex < active ? "past" : ""} key={lineIndex}>
          {words.map((word, wordIndex) => {
            const activeWord = positionMs >= word.startMs + displayOffsetMs && positionMs < word.endMs + displayOffsetMs;
            const pastWord = positionMs >= word.endMs + displayOffsetMs;
            const style = {
              "--word-entry-delay": `${Math.min(180, (phrasePosition * 5 + wordIndex) * 26)}ms`,
            } as CSSProperties;
            return <span className={`lyrics-assembly-word ${activeWord ? "active" : pastWord ? "past" : ""}`} style={style} key={`${word.startMs}-${wordIndex}`}>{word.text}{wordIndex < words.length - 1 ? " " : ""}</span>;
          })}
        </p>;
      })}
    </article>
  </div>;
});

export function LyricsView({
  track, text, positionMs, isPlaying = false, offsetMs = 0, source, loading = false,
  expanded = false, preview = false, visible = true, modeOverride, onExpand, onClose, onSeek, onImported, onOffsetSaved,
}: {
  track: Track; text: string; positionMs: number; isPlaying?: boolean; offsetMs?: number; source?: string | null;
  loading?: boolean; expanded?: boolean; preview?: boolean; visible?: boolean; onExpand?: () => void;
  modeOverride?: LyricsMode;
  onClose?: () => void; onSeek?: (positionMs: number) => void;
  onImported?: (result: LyricsData) => void; onOffsetSaved?: (offsetMs: number) => void;
}) {
  const lines = useMemo(() => parseLrc(text), [text]);
  const plainLines = useMemo(() => lines.length ? [] : text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean), [text, lines.length]);
  const [draftOffsetMs, setDraftOffsetMs] = useState(offsetMs);
  const displayOffsetMs = preview ? offsetMs : draftOffsetMs;
  const boundaries = useMemo(() => {
    const times = new Set<number>();
    for (const line of lines) {
      times.add(line.timeMs + displayOffsetMs);
      for (const word of line.words) {
        times.add(word.startMs + displayOffsetMs);
        // Trailing words carry a sentinel end so the highlight never expires early.
        if (word.endMs !== Number.MAX_SAFE_INTEGER) times.add(word.endMs + displayOffsetMs);
      }
    }
    return [...times].sort((first, second) => first - second);
  }, [lines, displayOffsetMs]);
  const smoothPositionMs = useSmoothPlaybackPosition(positionMs, isPlaying, track.id, visible && !preview, boundaries);
  const active = lines.reduce((index, line, lineIndex) => line.timeMs + displayOffsetMs <= smoothPositionMs ? lineIndex : index, -1);
  const onSeekRef = useRef(onSeek);
  onSeekRef.current = onSeek;
  const seekTo = useCallback((positionMs: number) => onSeekRef.current?.(positionMs), []);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [mode, setMode] = useState<LyricsMode>("scroll");
  const presentationMode = modeOverride ?? mode;
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<LyricsSearchResult[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [searching, setSearching] = useState(false);
  const [importing, setImporting] = useState(false);
  const [timingSaving, setTimingSaving] = useState(false);
  const [error, setError] = useState("");
  const [searchFailed, setSearchFailed] = useState(false);
  const requestId = useRef(0);

  useEffect(() => {
    setDraftOffsetMs(offsetMs);
  }, [track.id, offsetMs]);

  useEffect(() => {
    requestId.current += 1;
    setActionsOpen(false);
    setSearchOpen(false);
    setQuery("");
    setResults([]);
    setSelectedId(null);
    setError("");
    setSearchFailed(false);
  }, [track.id]);

  async function searchLyrics(value: string) {
    const currentRequest = ++requestId.current;
    setSearching(true);
    setError("");
    setSearchFailed(false);
    setSelectedId(null);
    try {
      const matches = await new Promise<LyricsSearchResult[]>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error("Lyrics search took too long. Check your connection and retry.")), 20_000);
        api.lyricsSearch(track.id, value).then(resolve, reject).finally(() => window.clearTimeout(timeout));
      });
      if (currentRequest === requestId.current) setResults(matches);
    } catch (reason) {
      if (currentRequest === requestId.current) {
        setResults([]);
        setSearchFailed(true);
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    } finally {
      if (currentRequest === requestId.current) setSearching(false);
    }
  }

  function openSearch() {
    const titleQuery = [track.title, track.artist].filter(Boolean).join(" · ");
    setQuery((current) => current.trim() ? current : titleQuery);
    setActionsOpen(true);
    setSearchOpen(true);
    if (!results.length) void searchLyrics("");
  }

  function toggleActions() {
    if (actionsOpen) setSearchOpen(false);
    setActionsOpen(!actionsOpen);
  }

  async function importSelected(item: LyricsSearchResult) {
    const lyrics = item.syncedLyrics?.trim() || item.plainLyrics?.trim();
    if (!lyrics) return;
    setImporting(true);
    setError("");
    try {
      const imported = await api.lyricsImport(track.id, lyrics, item.id);
      onImported?.(imported);
      setSearchOpen(false);
      setActionsOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setImporting(false);
    }
  }

  function adjustTiming(value: number) {
    if (timingSaving || value < -30_000 || value > 30_000) return;
    setDraftOffsetMs(value);
    setError("");
  }

  async function saveTiming() {
    if (timingSaving || draftOffsetMs === offsetMs) return;
    setTimingSaving(true);
    setError("");
    try {
      const saved = await api.lyricsSetOffset(track.id, draftOffsetMs);
      setDraftOffsetMs(saved);
      onOffsetSaved?.(saved);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setTimingSaving(false);
    }
  }

  if (preview) {
    const currentLine = lines[active];
    return <button className="lyrics-current-preview" type="button" aria-label={`Open lyrics for ${track.title}`} onClick={onExpand}>
      {currentLine?.text || plainLines[0] || "Lyrics available · Tap to open"}
    </button>;
  }

  const selected = results.find((item) => item.id === selectedId);
  const previewText = selected?.syncedLyrics?.trim() || selected?.plainLyrics?.trim() || "";
  const previewLines = previewText.split(/\r?\n/).map((line) => line.replace(/^\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]\s*/, "").trim()).filter(Boolean).slice(0, 5);
  const errorAlert = error ? <div className="lyrics-search-error" role="alert">
    <span>{error}</span>
    {searchFailed && <button type="button" className="lyrics-search-retry" onClick={() => void searchLyrics(query)}>Retry</button>}
    <button type="button" aria-label="Dismiss lyrics alert" title="Dismiss alert" onClick={() => setError("")}><X size={15} /></button>
  </div> : null;

  return <section className={`lyrics-view ${expanded ? "expanded" : ""}`} aria-label={`Lyrics for ${track.title}`}>
    <div className="lyrics-backdrop"><Cover className="lyrics-backdrop-art" keys={[track.artworkKey]} /></div>
    <header className="lyrics-heading">
      <div className="lyrics-heading-source">
        {source?.startsWith("LRCLIB:")
          ? <span className="lyrics-source-badge" title="Imported from LRCLIB" aria-label="Lyrics source: LRCLIB">L</span>
          : source === "YouTube:captions"
            ? <span className="lyrics-source-badge" title="YouTube captions" aria-label="Lyrics source: YouTube captions">Y</span>
            : null}
      </div>
      <div className="lyrics-actions">
        <div className="lyrics-mode-picker" role="group" aria-label="Lyrics presentation">
          <button className={presentationMode === "scroll" ? "active" : ""} type="button" aria-label="Classic scrolling lyrics" title="Classic lyrics" aria-pressed={presentationMode === "scroll"} onClick={() => setMode("scroll")}><Rows3 size={15} /><span>Scroll</span></button>
          <button className={presentationMode === "kinetic" ? "active" : ""} type="button" aria-label="Kinetic lyrics" title="Kinetic lyrics" aria-pressed={presentationMode === "kinetic"} onClick={() => setMode("kinetic")}><Zap size={15} /><span>Kinetic</span></button>
          <button className={presentationMode === "assembly" ? "active" : ""} type="button" aria-label="Word assembly lyrics" title="Word assembly" aria-pressed={presentationMode === "assembly"} onClick={() => setMode("assembly")}><Sparkles size={15} /><span>Words</span></button>
        </div>
        {source === "YouTube:captions" && <button type="button" aria-label="Find song lyrics to replace captions" title="Find song lyrics" onClick={openSearch}><Search size={17} /></button>}
        <button type="button" className={draftOffsetMs !== offsetMs ? "lyrics-actions-unsaved" : undefined} aria-label={`${actionsOpen ? "Hide" : "Show"} lyrics actions${draftOffsetMs !== offsetMs ? ", unsaved timing changes" : ""}`} aria-expanded={actionsOpen} title={draftOffsetMs !== offsetMs ? "Unsaved timing changes" : actionsOpen ? "Hide actions" : "Lyrics actions"} onClick={toggleActions}><MoreHorizontal size={19} /></button>
        {onExpand && <button aria-label="Open lyrics in full mode" title="Full mode" onClick={onExpand}><Maximize2 size={17} /></button>}
        {onClose && <button aria-label="Close lyrics" title="Close lyrics" onClick={onClose}><X size={18} /></button>}
      </div>
    </header>
    {actionsOpen && <div className="lyrics-actions-panel">
      <button type="button" className="lyrics-search-toggle" aria-expanded={searchOpen} onClick={() => searchOpen ? setSearchOpen(false) : openSearch()}><Search size={16} />{searchOpen ? "Close search" : "Search lyrics"}</button>
      {!searchOpen && lines.length > 0 && <div className="lyrics-timing-tools" aria-label="Adjust lyric timing">
        <span>Timing {draftOffsetMs === 0 ? "0.0" : `${draftOffsetMs > 0 ? "+" : ""}${(draftOffsetMs / 1000).toFixed(1)}`}s</span>
        <button disabled={timingSaving || draftOffsetMs <= -30_000} onClick={() => adjustTiming(draftOffsetMs - 500)} aria-label="Show lyrics half a second earlier"><Minus size={15} />0.5s</button>
        <button disabled={timingSaving || draftOffsetMs >= 30_000} onClick={() => adjustTiming(draftOffsetMs + 500)} aria-label="Show lyrics half a second later"><Plus size={15} />0.5s</button>
        {draftOffsetMs !== 0 && <button disabled={timingSaving} onClick={() => adjustTiming(0)} aria-label="Reset lyric timing"><RotateCcw size={14} /></button>}
        {draftOffsetMs !== offsetMs && <>
          <button className="lyrics-timing-cancel" disabled={timingSaving} onClick={() => setDraftOffsetMs(offsetMs)}>Cancel</button>
          <button className="lyrics-timing-save" disabled={timingSaving} onClick={() => void saveTiming()}>{timingSaving ? "Saving…" : "Save timing"}</button>
        </>}
      </div>}
    </div>}
    {searchOpen ? <div className="lyrics-search-panel">
      <form className="lyrics-search-form" onSubmit={(event: FormEvent) => { event.preventDefault(); void searchLyrics(query); }}>
        <input aria-label="Search lyrics by song or artist" placeholder="Song title or artist" value={query} onChange={(event) => setQuery(event.target.value)} />
        <button type="submit" disabled={searching}>{searching ? "Searching…" : "Search"}</button>
      </form>
      {errorAlert}
      {searching ? <div className="lyrics-search-skeleton" role="status" aria-label="Searching lyrics">
        {Array.from({ length: 5 }, (_, index) => <div className="lyrics-search-skeleton-row" aria-hidden="true" key={index}>
          <span><i /><i /></span><i />
        </div>)}
      </div> : error ? null : results.length ? <div className="lyrics-search-results">
        {results.map((item) => <button className={`lyrics-search-result ${selectedId === item.id ? "selected" : ""}`} key={item.id} onClick={() => setSelectedId(item.id)}>
          <span><strong>{item.trackName}</strong><small>{item.artistName}{item.albumName ? ` · ${item.albumName}` : ""}</small></span>
          <span className="lyrics-result-meta">{item.duration !== null && `${durationLabel(item.duration)} · `}{item.syncedLyrics ? "Synced" : "Plain"}</span>
        </button>)}
      </div> : <p className="lyrics-search-status">{searchFailed ? "Search again to retry." : "No lyrics found. Try a shorter song or artist name."}</p>}
      {selected && <div className="lyrics-import-preview" role="group" aria-label={`Lyrics preview for ${selected.trackName}`}>
        <div className="lyrics-import-preview-copy">
          <strong>{selected.trackName}</strong>
          <span>{selected.artistName}{selected.albumName ? ` · ${selected.albumName}` : ""}</span>
          <small>{selected.duration !== null ? `${durationLabel(selected.duration)} · ` : ""}{selected.syncedLyrics?.trim() ? "Synced" : "Plain"} lyrics</small>
        </div>
        <button disabled={importing || !previewText.trim()} onClick={() => void importSelected(selected)}>{importing ? "Importing…" : "Import lyrics"}</button>
        <div className="lyrics-import-preview-lines">
          {previewLines.length ? previewLines.map((line, index) => <p key={index}>{line}</p>) : <p className="lyrics-import-preview-empty">No lyric text is available for this match.</p>}
        </div>
      </div>}
    </div> : <>
      {errorAlert}
      {lines.length || plainLines.length ? lines.length && presentationMode !== "scroll" ? (
        presentationMode === "kinetic" ? <KineticLyrics lines={lines} active={active} positionMs={smoothPositionMs} displayOffsetMs={displayOffsetMs} /> : <AssemblyLyrics lines={lines} active={active} positionMs={smoothPositionMs} displayOffsetMs={displayOffsetMs} />
      ) : <LyricsLineList
        lines={lines}
        plainLines={plainLines}
        active={active}
        trackId={track.id}
        displayOffsetMs={displayOffsetMs}
        visible={visible}
        onSeek={onSeek ? seekTo : undefined}
      /> : <div className="lyrics-scroll"><div className="lyrics-unavailable">
        <strong>{loading ? "Loading lyrics…" : "No lyrics saved"}</strong>
        {!loading && <><span>Search for this song and import the match you want.</span><button className="lyrics-find-button" onClick={openSearch}><Search size={16} />Search lyrics</button></>}
      </div></div>}
    </>}
  </section>;
}
