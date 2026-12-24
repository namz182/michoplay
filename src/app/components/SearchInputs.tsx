import { startTransition, useEffect, useRef, useState, type ReactNode } from "react";
import { Compass, Search, X } from "lucide-react";

/** Keep keystrokes local; publish settled queries without blocking input or focus. */
export function useBufferedSearch(value: string, onChange: (value: string) => void, delay = 120) {
  const [draft, setDraft] = useState(value);
  const timer = useRef<number | null>(null);
  const emitted = useRef(value);
  const callback = useRef(onChange);
  callback.current = onChange;
  useEffect(() => {
    // A parent echo may arrive after the next keystroke. Never replace that newer draft.
    if (value !== emitted.current) {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
      emitted.current = value;
      setDraft(value);
    }
  }, [value]);
  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);
  const publish = (next: string) => {
    timer.current = null;
    emitted.current = next;
    startTransition(() => callback.current(next));
  };
  const update = (next: string) => {
    setDraft(next);
    if (timer.current !== null) window.clearTimeout(timer.current);
    if (!next) publish(next);
    else timer.current = window.setTimeout(() => publish(next), delay);
  };
  return [draft, update] as const;
}

export function DesktopGlobalSearch({
  value,
  open,
  content,
  onChange,
  onOpenChange,
  onBrowse,
}: {
  value: string;
  open: boolean;
  content: ReactNode;
  onChange: (value: string) => void;
  onOpenChange: (open: boolean) => void;
  onBrowse: () => void;
}) {
  const [draft, update] = useBufferedSearch(value, onChange);
  const setOpen = (next: boolean) => startTransition(() => onOpenChange(next));
  const clear = () => { update(""); setOpen(true); };
  return (
    <div className={`global-search-wrap ${open ? "expanded" : ""}`}>
    <div className={`search-box global-search ${open ? "expanded" : ""}`} role="search">
      <Search size={17} />
      <input
        aria-label="Search all music"
        aria-expanded={open}
        aria-controls="global-search-results"
        placeholder="What do you want to play?"
        value={draft}
        onFocus={() => setOpen(true)}
        onChange={(event) => { update(event.target.value); setOpen(true); }}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
          else if (event.key === "ArrowDown") {
            event.preventDefault();
            document.querySelector<HTMLButtonElement>(".global-search-result")?.focus();
          } else if (event.key === "Enter") event.preventDefault();
        }}
      />
      {draft && <button className="icon-button" aria-label="Clear search" onClick={clear}><X size={15} /></button>}
      {open && <div className="global-search-popover" id="global-search-results" role="listbox" aria-label="Search results">{content}</div>}
    </div>
    <button className="global-search-browse" type="button" aria-label="Browse music" title="Browse music" onClick={() => { update(""); onBrowse(); }}><Compass size={19} /></button>
    </div>
  );
}

export function BufferedYoutubeSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  const timer = useRef<number | null>(null);
  useEffect(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setDraft(value);
  }, [value]);
  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);
  const update = (next: string) => {
    setDraft(next);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      onChange(next);
    }, 100);
  };
  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setDraft("");
    onChange("");
  };
  return (
    <label className="search-box youtube-global-search">
      <Search size={17} />
      <input type="text" aria-label="Search YouTube" placeholder="Song, artist, or paste a link" value={draft} onChange={(event) => update(event.target.value)} />
      {draft && <button type="button" aria-label="Clear search" onClick={clear}><X size={15} /></button>}
    </label>
  );
}
