import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ChevronDown, CircleHelp, ExternalLink, History, LoaderCircle, Plus, RefreshCw, Settings2, ShieldCheck, UserRound, X } from "lucide-react";
import { replayApi } from "../../features/replay/service";
import type { BackendSettings, BackendUser } from "../../lib/backend";

const profileNameKey = "michoplay-profile-name";
const profileSeedKey = "michoplay-profile-seed";
let privateSessionEnabled = false;
let restoreReplayTracking = false;

function savedValue(key: string, fallback: string) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function avatarUrl(seed: string) {
  return `https://api.dicebear.com/9.x/adventurer-neutral/svg?seed=${encodeURIComponent(seed)}&backgroundColor=1c2423`;
}

function fallbackAvatar(event: SyntheticEvent<HTMLImageElement>) {
  event.currentTarget.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 80 80'%3E%3Crect width='80' height='80' fill='%231c2423'/%3E%3Ccircle cx='40' cy='31' r='15' fill='%237e8b86'/%3E%3Cpath d='M12 80c2-19 13-29 28-29s26 10 28 29' fill='%237e8b86'/%3E%3C/svg%3E";
}

export function ProfileMenu({ onSettings, onRecents, supportUrl, user = null, settings = null, authBusy = false, authError = "", lastSyncedAt = null, syncBusy = false, syncError = "", syncIssueCount = 0, mobileSidebar = false, onSignIn, onAccountDashboard, onSignOut, onUpdateSettings, onPrivateSessionChange, onSyncNow, onReviewSyncIssues }: {
  onSettings: () => void;
  onRecents: () => void;
  supportUrl: string;
  user?: BackendUser | null;
  settings?: BackendSettings | null;
  authBusy?: boolean;
  authError?: string;
  lastSyncedAt?: string | null;
  syncBusy?: boolean;
  syncError?: string;
  syncIssueCount?: number;
  mobileSidebar?: boolean;
  onSignIn: () => void;
  onAccountDashboard: () => void;
  onSignOut: () => void;
  onUpdateSettings: (settings: Partial<BackendSettings>) => void;
  onPrivateSessionChange: (enabled: boolean) => void;
  onSyncNow: () => void;
  onReviewSyncIssues?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(() => savedValue(profileNameKey, "Guest listener"));
  const [seed, setSeed] = useState(() => savedValue(profileSeedKey, "michoplay-guest"));
  const [privateSession, setPrivateSession] = useState(privateSessionEnabled);
  const [profileEditor, setProfileEditor] = useState(false);
  const [syncSettingsOpen, setSyncSettingsOpen] = useState(false);
  const [signInDialogOpen, setSignInDialogOpen] = useState(false);
  const [signInTimedOut, setSignInTimedOut] = useState(false);
  const [notice, setNotice] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const renderMenu = (content: ReactNode) => mobileSidebar ? createPortal(content, document.body) : content;

  useEffect(() => {
    if (open) popoverRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (user) setSignInDialogOpen(false);
  }, [user]);

  useEffect(() => {
    if (!signInDialogOpen || user || authBusy || authError) {
      if (!signInDialogOpen || user) setSignInTimedOut(false);
      return;
    }
    const timeout = window.setTimeout(() => setSignInTimedOut(true), 90_000);
    return () => window.clearTimeout(timeout);
  }, [signInDialogOpen, user, authBusy, authError]);

  useEffect(() => {
    if (!signInDialogOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !authBusy) setSignInDialogOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [signInDialogOpen, authBusy]);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node) && !popoverRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setProfileEditor(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && open) {
        setOpen(false);
        setProfileEditor(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    function restoreOnExit() {
      if (privateSessionEnabled && restoreReplayTracking) void replayApi.setTracking(true);
    }
    window.addEventListener("pagehide", restoreOnExit);
    return () => window.removeEventListener("pagehide", restoreOnExit);
  }, []);

  async function togglePrivateSession() {
    if (!privateSession) {
      try {
        const recap = isTauri() ? await replayApi.get(0, Date.now()) : { trackingEnabled: true };
        restoreReplayTracking = recap.trackingEnabled;
        if (isTauri() && recap.trackingEnabled) await replayApi.setTracking(false);
        privateSessionEnabled = true;
        setPrivateSession(true);
        onPrivateSessionChange(true);
        setNotice("Private session on. Replay won’t record this listening session.");
      } catch {
        setNotice("Private session couldn’t start. Try again.");
      }
      return;
    }

    try {
      if (isTauri() && restoreReplayTracking) await replayApi.setTracking(true);
      restoreReplayTracking = false;
      privateSessionEnabled = false;
      setPrivateSession(false);
      onPrivateSessionChange(false);
      setNotice("Private session off.");
    } catch {
      setNotice("Replay tracking couldn’t be restored. Check Replay settings.");
    }
  }

  function saveProfile() {
    const nextName = name.trim() || "Guest listener";
    setName(nextName);
    try {
      localStorage.setItem(profileNameKey, nextName);
      localStorage.setItem(profileSeedKey, seed);
    } catch {
      setNotice("Profile changes couldn’t be saved on this device.");
      return;
    }
    setProfileEditor(false);
    setNotice("Profile saved on this device.");
  }

  return (
    <div className={`profile-menu-anchor ${mobileSidebar ? "profile-menu-mobile-anchor" : ""}`} ref={rootRef}>
      <button
        ref={triggerRef}
        className={`profile-avatar-button ${mobileSidebar ? "mobile-profile-avatar-button" : ""}`}
        aria-label="Open profile menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => { setOpen((value) => { const next = !value; if (next) setSyncSettingsOpen(false); return next; }); setNotice(""); }}
      >
        <img src={avatarUrl(seed)} alt="" onError={fallbackAvatar} />
      </button>
      {open && renderMenu(
        <>
        {mobileSidebar && <button className="profile-menu-backdrop" aria-label="Close profile sidebar" onClick={() => setOpen(false)} />}
        <div ref={popoverRef} className={`profile-menu-popover ${mobileSidebar ? "profile-menu-mobile-sidebar" : ""}`} role="menu" aria-label="Profile menu" onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"], [role="menuitemcheckbox"]'));
          const index = items.indexOf(document.activeElement as HTMLButtonElement);
          const step = event.key === "ArrowDown" ? 1 : -1;
          items[(index + step + items.length) % items.length]?.focus();
          event.preventDefault();
        }}>
          {mobileSidebar && <div className="profile-mobile-account-card">
            <div className="profile-mobile-account-top">
              <button className="profile-mobile-account-profile" role="menuitem" disabled={authBusy} onClick={() => {
                setOpen(false);
                if (user) onAccountDashboard();
                else { setSignInDialogOpen(true); onSignIn(); }
              }}>
                <img src={avatarUrl(seed)} alt="" onError={fallbackAvatar} />
                <span><strong>{user?.name ?? name}</strong><small>{user ? "View account" : "Guest profile"}</small></span>
                {user && <ExternalLink size={16} />}
              </button>
              <button className="profile-mobile-account-close" aria-label="Close profile sidebar" onClick={() => setOpen(false)}><X size={19} /></button>
            </div>
            {!user && <button className="profile-mobile-add-account" role="menuitem" onClick={() => { setOpen(false); setSignInDialogOpen(true); onSignIn(); }}><span><Plus size={18} /></span>Add account</button>}
          </div>}
          {profileEditor ? (
            <div className="profile-editor">
              <div className="profile-menu-heading">
                <strong>Edit profile</strong>
                <button aria-label="Close profile editor" onClick={() => setProfileEditor(false)}><X size={16} /></button>
              </div>
              <label>
                Display name
                <input value={name} maxLength={40} onChange={(event) => setName(event.target.value)} />
              </label>
              <div className="profile-avatar-picker">
                <img src={avatarUrl(seed)} alt="Profile avatar preview" onError={fallbackAvatar} />
                <button onClick={() => setSeed(`michoplay-${crypto.randomUUID()}`)}>New avatar</button>
              </div>
              <button className="profile-save-button" onClick={saveProfile}>Save profile</button>
            </div>
          ) : (
            <>
              {!mobileSidebar && <button role="menuitem" disabled={authBusy} onClick={() => {
                if (user) {
                  setOpen(false);
                  onAccountDashboard();
                }
                else {
                  setOpen(false);
                  setSignInDialogOpen(true);
                  onSignIn();
                }
              }}>
                <span>{authBusy ? "Connecting account…" : user ? "Account" : "Sign in"}</span>
                {user && <small>{user.name} · {user.email}</small>}
                <ExternalLink size={15} />
              </button>}
              {user && <div className={`profile-menu-sync ${mobileSidebar ? "profile-mobile-sync" : ""}`}>
                <div className="profile-menu-sync-copy">
                  <span>Last synced</span>
                  <time>{lastSyncedAt && Number.isFinite(Date.parse(lastSyncedAt))
                    ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(lastSyncedAt))
                    : "Not synced yet"}</time>
                </div>
                <button role="menuitem" className="profile-menu-sync-button" disabled={syncBusy || authBusy} aria-busy={syncBusy} onClick={onSyncNow}>
                  <RefreshCw size={14} className={syncBusy ? "profile-menu-sync-spin" : ""} />
                  <span>{syncBusy ? "Syncing…" : "Sync now"}</span>
                </button>
              </div>}
              {user && syncIssueCount > 0 ? (
                <button role="menuitem" className="profile-menu-sync-issue" onClick={() => { setOpen(false); onReviewSyncIssues?.(); }}>
                  <span>Review {syncIssueCount} sync {syncIssueCount === 1 ? "issue" : "issues"}</span>
                  <ExternalLink size={15} />
                </button>
              ) : user && syncError && <p className="profile-menu-notice" role="status">{syncError}</p>}
              <button role="menuitem" onClick={() => setProfileEditor(true)}>{mobileSidebar && <UserRound size={19} />}<span>Profile</span></button>
              <button role="menuitem" onClick={() => { onRecents(); setOpen(false); }}>{mobileSidebar && <History size={19} />}<span>Recents</span></button>
              <button role="menuitem" onClick={() => { void openUrl(supportUrl); setOpen(false); }}>
                {mobileSidebar && <CircleHelp size={19} />}<span>Support</span><ExternalLink size={15} />
              </button>
              <button role="menuitem" aria-expanded={syncSettingsOpen} onClick={() => setSyncSettingsOpen((value) => !value)}>
                {mobileSidebar && <ShieldCheck size={19} />}<span>Sync & privacy</span><ChevronDown className={syncSettingsOpen ? "profile-menu-chevron is-open" : "profile-menu-chevron"} size={15} />
              </button>
              {syncSettingsOpen && <div className="profile-menu-settings" role="group" aria-label="Sync and privacy settings">
                <button role="menuitemcheckbox" aria-checked={privateSession} onClick={() => void togglePrivateSession()}>
                  <span>Private session</span><span className={`profile-menu-switch ${privateSession ? "on" : ""}`} aria-hidden="true"><i /></span>
                </button>
                {user && settings && <>
                  <button role="menuitemcheckbox" aria-checked={settings.cloud_sync_enabled} disabled={authBusy} onClick={() => onUpdateSettings({ cloud_sync_enabled: !settings.cloud_sync_enabled })}>
                    <span>Cloud sync</span><span className={`profile-menu-switch ${settings.cloud_sync_enabled ? "on" : ""}`} aria-hidden="true"><i /></span>
                  </button>
                  <button role="menuitemcheckbox" aria-checked={settings.playlist_sync_enabled} disabled={authBusy || !settings.cloud_sync_enabled} onClick={() => onUpdateSettings({ playlist_sync_enabled: !settings.playlist_sync_enabled })}>
                    <span>Playlists & favorites</span><span className={`profile-menu-switch ${settings.playlist_sync_enabled ? "on" : ""}`} aria-hidden="true"><i /></span>
                  </button>
                  <button role="menuitemcheckbox" aria-checked={settings.listening_history_enabled} disabled={authBusy} onClick={() => onUpdateSettings({ listening_history_enabled: !settings.listening_history_enabled })}>
                    <span>Listening history sync</span><span className={`profile-menu-switch ${settings.listening_history_enabled ? "on" : ""}`} aria-hidden="true"><i /></span>
                  </button>
                  <button role="menuitemcheckbox" aria-checked={settings.analytics_sync_enabled} disabled={authBusy} onClick={() => onUpdateSettings({ analytics_sync_enabled: !settings.analytics_sync_enabled })}>
                    <span>Listening analytics</span><span className={`profile-menu-switch ${settings.analytics_sync_enabled ? "on" : ""}`} aria-hidden="true"><i /></span>
                  </button>
                </>}
              </div>}
              <button role="menuitem" onClick={() => { onSettings(); setOpen(false); }}>{mobileSidebar && <Settings2 size={19} />}<span>Settings</span></button>
              {user && <>
                <div className="profile-menu-rule" />
                <button role="menuitem" disabled={authBusy} onClick={onSignOut}>Log out</button>
              </>}
            </>
          )}
          {notice && <p className="profile-menu-notice" role="status">{notice}</p>}
        </div>
        </>
      )}
      {signInDialogOpen && !user && createPortal(
        <div className="profile-auth-overlay" onPointerDown={(event) => {
          if (event.target === event.currentTarget && !authBusy) setSignInDialogOpen(false);
        }}>
          <section className="profile-auth-dialog" role="dialog" aria-modal="true" aria-labelledby="profile-auth-title" aria-busy={authBusy}>
            <div className="profile-auth-dialog-heading">
              <img className="profile-auth-mark" src={avatarUrl(seed)} alt="" onError={fallbackAvatar} />
              <button className="profile-auth-close" aria-label="Close sign-in dialog" disabled={authBusy} onClick={() => setSignInDialogOpen(false)}><X size={18} /></button>
            </div>
            <div className="profile-auth-copy">
              <h2 id="profile-auth-title">{authError || signInTimedOut ? "Sign-in needs attention" : "Sign in to MichoPlay"}</h2>
              <p>{authError || (signInTimedOut
                ? "This is taking longer than expected. Check the browser for a Google prompt. If it’s stuck, close that page and try again."
                : "Continue with Google in your browser. This window will close when your account is connected.")}</p>
            </div>
            <div className={`profile-auth-status ${authError || signInTimedOut ? "error" : ""}`} role="status" aria-live="polite">
              {authBusy ? <LoaderCircle className="profile-auth-spinner" size={18} /> : authError || signInTimedOut ? <span aria-hidden="true">!</span> : <span className="profile-auth-waiting-dot" aria-hidden="true" />}
              <span>{authBusy ? "Opening Google sign-in…" : authError ? "Check the message and try again." : signInTimedOut ? "Still waiting for Google sign-in." : "Waiting for Google sign-in…"}</span>
            </div>
            {(authError || signInTimedOut) && <button className="profile-auth-retry" onClick={() => { setSignInTimedOut(false); onSignIn(); }} disabled={authBusy}>Try again</button>}
          </section>
        </div>,
        document.body,
      )}
    </div>
  );
}
