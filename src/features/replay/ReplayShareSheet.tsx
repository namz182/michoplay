import { useEffect, useRef, useState } from "react";
import { Drawer } from "vaul";
import { Check, Copy, Download, Share2, X } from "lucide-react";
import type { ArtworkMap } from "./render";
import type { ReplaySnapshot, ReplayTrack, Story } from "./types";
import { canShareReplayImage, createReplayShareImage, michoplayWebsiteUrl, replayShareText, shareReplayImage } from "./share";
import { saveReplay } from "./service";
import { useReducedMotion } from "./useReducedMotion";
import "./share.css";

type Asset = { file: File; url: string };
export default function ReplayShareSheet({ data, story, cue, artwork, container, onClose }: {
  data: ReplaySnapshot; story: Story; cue?: ReplayTrack; artwork: Promise<ArtworkMap>;
  container: HTMLElement; onClose: () => void;
}) {
  const [asset, setAsset] = useState<Asset | null>(null), [error, setError] = useState("");
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState(""), [attempt, setAttempt] = useState(0);
  const reduced = useReducedMotion();
  const trigger = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  useEffect(() => {
    let active = true, url = "";
    setError(""); setAsset(null);
    void artwork.then(images => createReplayShareImage(data, story, images, cue)).then(blob => {
      if (!active) return;
      url = URL.createObjectURL(blob);
      setAsset({ file: new File([blob], `MichoPlay-Replay-${story.id}.png`, { type: "image/png" }), url });
    }).catch(failure => { if (active) setError(failure instanceof Error ? failure.message : "Your share image couldn’t be created. Try again."); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [data, story, cue, artwork, attempt]);
  async function act(action: "share" | "save" | "copy") {
    if (busy) return;
    setBusy(true); setNotice("");
    try {
      if (action === "copy") {
        await navigator.clipboard.writeText(michoplayWebsiteUrl); setNotice("App link copied.");
      } else if (asset && action === "share") {
        setNotice(await shareReplayImage(asset.file, replayShareText(data, story)));
      } else if (asset) {
        setNotice(await saveReplay(asset.file, "png") ? "Image saved." : "Save cancelled.");
      }
    } catch (failure) {
      setNotice(failure instanceof Error && failure.name === "AbortError" ? "Sharing cancelled." : failure instanceof Error ? failure.message : typeof failure === "string" ? failure : "That action couldn’t be completed. Try again.");
    } finally { setBusy(false); }
  }
  return (
    <Drawer.Root open={open} onOpenChange={setOpen} onAnimationEnd={visible => { if (!visible) onClose(); }} container={container}
      autoFocus handleOnly noBodyStyles shouldScaleBackground={false} repositionInputs={false}>
      <Drawer.Portal container={container}>
        <Drawer.Overlay className="replay-share-overlay" />
        <Drawer.Content className={`replay-share-sheet${reduced ? " reduced-motion" : ""}`} onCloseAutoFocus={event => { event.preventDefault(); if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true }); }} onKeyDown={event => event.stopPropagation()} onEscapeKeyDown={event => { event.preventDefault(); setOpen(false); }}>
          <Drawer.Handle className="replay-share-handle" />
          <header className="replay-share-heading">
            <Drawer.Title>Share your Replay</Drawer.Title>
            <Drawer.Close aria-label="Close sharing"><X size={21} /></Drawer.Close>
          </header>
          <Drawer.Description className="replay-share-description">{story.title} · A moment from your music.</Drawer.Description>
          <div className="replay-share-preview" data-vaul-no-drag>
            {asset ? <img src={asset.url} alt={`MichoPlay Replay: ${story.title}. Includes the current story, MichoPlay branding, and app website.`} /> : error ?
              <div role="alert"><p>{error}</p><button onClick={() => setAttempt(value => value + 1)}>Try again</button></div> :
              <p role="status">Creating your image…</p>}
          </div>
          <div className="replay-share-actions" data-vaul-no-drag>
            <button disabled={!asset || busy || !canShareReplayImage(asset.file)} onClick={() => void act("share")}><span><Share2 size={24} /></span>Share image</button>
            <button disabled={!asset || busy} onClick={() => void act("save")}><span><Download size={24} /></span>Save image</button>
            <button disabled={busy} onClick={() => void act("copy")}><span>{notice === "App link copied." ? <Check size={24} /> : <Copy size={24} />}</span>Copy app link</button>
          </div>
          {asset && !canShareReplayImage(asset.file) && <p className="replay-share-hint">Save the image and copy the link to share from this device.</p>}
          <p className="replay-share-notice" role="status">{notice}</p>
          <a className="replay-share-link" href={michoplayWebsiteUrl} target="_blank" rel="noreferrer">michoplay.mainza.dev</a>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
