import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";

/**
 * Shows text in full, scrolling it back and forth only when it would otherwise
 * be clipped. Titles that fit are left completely static — no animation, no
 * layer — so this stays free for the common case.
 */
export function MarqueeText({ text, className, speed = 42 }: { text: string; className?: string; speed?: number }) {
  const trackRef = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);

  useEffect(() => {
    const track = trackRef.current;
    const frame = track?.parentElement;
    if (!track || !frame) return;
    const measure = () => {
      // A couple of pixels of slack keeps sub-pixel rounding from starting a
      // scroll on text that actually fits.
      const overflow = track.scrollWidth - frame.clientWidth;
      setShift(overflow > 3 ? overflow : 0);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    observer.observe(track);
    return () => observer.disconnect();
  }, [text]);

  const style = shift
    ? ({ "--marquee-shift": `${-shift}px`, "--marquee-duration": `${Math.max(6, (shift / speed) * 2 + 3)}s` } as CSSProperties)
    : undefined;

  return (
    <span className={`marquee ${shift ? "is-scrolling" : ""} ${className ?? ""}`} title={text}>
      <span className="marquee-track" ref={trackRef} style={style}>{text}</span>
    </span>
  );
}
