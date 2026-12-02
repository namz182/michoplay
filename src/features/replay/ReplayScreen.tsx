import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  ArrowUpRight,
  AudioLines,
  ChevronRight,
  CirclePlay,
  Clock3,
  Disc3,
  Headphones,
  LockKeyhole,
  Play,
  Pause,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
} from "lucide-react";
import { ReplayAudio } from "./audio";
import { takeReplayPlayback } from "./playbackHandoff";
import { Cover, useArtwork } from "../../app/Artwork";
import {
  availableStories,
  dateRange,
  favoriteHour,
  localDate,
  milestones,
  minutes,
  number,
  periodLabel,
  personality,
  snapshot,
  localSoundtrack,
  withLocalMetadata,
  storyRegistry,
} from "./model";
import { replayApi } from "./service";
import { StoryPlayer } from "./StoryPlayer";
import type {
  Period,
  Ranked,
  Recap,
  ReplaySnapshot,
  ReplayTrack,
  StoryId,
} from "./types";
import "./replay.css";

function RankList({
  title,
  items,
  kind,
  onPlay,
}: {
  title: string;
  items: Ranked[];
  kind: "track" | "artist" | "album" | "genre";
  onPlay: (id: number) => void;
}) {
  return (
    <section className="replay-ranking">
      <h2>{title}</h2>
      {items.length ? (
        <ol>
          {items.map((item, i) => (
            <li key={`${item.name}-${item.artist}`}>
              <span className="replay-rank">{i + 1}</span>
              <Cover
                className={kind === "artist" ? "replay-artist-art" : ""}
                keys={[item.artworkKey]}
                icon={
                  kind === "genre" ? (
                    <AudioLines size={20} />
                  ) : (
                    <Disc3 size={20} />
                  )
                }
              />
              <span className="replay-rank-copy">
                <strong>{item.name}</strong>
                <small>
                  {kind === "track" || kind === "album"
                    ? item.artist
                    : `${number(Math.floor(item.listenedMs / 60_000))} minutes`}
                </small>
              </span>
              <span className="replay-rank-count">
                {number(item.plays)}
                <small>plays</small>
              </span>
              {item.trackId !== null && (
                <button
                  className="replay-play-song"
                  aria-label={`Play ${item.name}`}
                  onClick={() => onPlay(item.trackId!)}
                >
                  <Play size={15} fill="currentColor" />
                </button>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="replay-small-empty">
          {kind === "genre"
            ? "Genre insights appear when your songs have genre tags."
            : "Your favorites will find their way here as you listen."}
        </p>
      )}
    </section>
  );
}
export function ReplayScreen({
  onPlay,
  onPlayTop,
  onSongs,
  tracks,
  currentTrackId,
  isPlaying,
}: {
  tracks: ReplayTrack[];
  currentTrackId: number | null;
  isPlaying: boolean;
  onPlay: (id: number) => void;
  onPlayTop: (ids: number[]) => void;
  onSongs: () => void;
}) {
  const [period, setPeriod] = useState<Period>("all"),
    [from, setFrom] = useState(() =>
      localDate(new Date(new Date().getFullYear(), 0, 1)),
    ),
    [until, setUntil] = useState(() => localDate(new Date()));
  const [rawRecap, setRecap] = useState<Recap | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [watch, setWatch] = useState<{
      data: ReplaySnapshot;
      audio: ReplayAudio;
    } | null>(null),
    [busy, setBusy] = useState(false),
    [confirmClear, setConfirmClear] = useState(false);
  const recap = useMemo(
    () => (rawRecap ? withLocalMetadata(rawRecap, tracks) : null),
    [rawRecap, tracks],
  );
  const revision = useRef(0),
    confirmDialog = useRef<HTMLDialogElement>(null);
  const refresh = useCallback(async () => {
    const id = ++revision.current;
    const range = dateRange(period, from, until);
    if (!range) {
      setError("Choose a valid date range ending today or earlier.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const next = await replayApi.get(range.start, range.end);
      if (id === revision.current) setRecap(next);
    } catch (error) {
      if (id === revision.current)
        setError(
          typeof error === "string"
            ? error
            : "Your Replay couldn’t be loaded. Check app storage and try again.",
        );
    } finally {
      if (id === revision.current) setLoading(false);
    }
  }, [period, from, until]);
  useEffect(() => {
    void refresh();
    return () => {
      revision.current++;
    };
  }, [refresh]);
  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    let timer = 0;
    const update = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (active) void refresh();
      }, 300);
    };
    if (isTauri())
      void listen("listening-history-updated", update)
        .then((fn) => {
          if (active) unlisten = fn;
          else fn();
        })
        .catch(() => {});
    const onVisible = () => {
      if (!document.hidden) update();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      unlisten?.();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);
  useEffect(() => {
    if (!confirmClear) return;
    const before = document.activeElement as HTMLElement | null;
    confirmDialog.current?.showModal();
    return () => before?.focus();
  }, [confirmClear]);
  const label = periodLabel(period, from, until),
    ready = recap && !loading && !error,
    stories = recap ? availableStories(recap) : [];
  const nextMilestone = milestones.find(
    (value) => value > (recap?.totalPlays ?? 0),
  );
  const soundtrack = recap
    ? localSoundtrack(recap, tracks, currentTrackId)
    : tracks.slice(0, 5);
  const bannerTrack =
    (isPlaying
      ? tracks.find((track) => track.id === currentTrackId)
      : undefined) ?? soundtrack[0];
  const bannerArtwork = useArtwork(bannerTrack?.artworkKey);
  function openReplay(initialStory?: StoryId) {
    if (!recap || !ready) return;
    const data = { ...snapshot(recap, label), soundtrack, initialStory };
    const audio = new ReplayAudio(0.75, takeReplayPlayback);
    setWatch({ data, audio });
  }
  async function tracking(enabled: boolean) {
    setBusy(true);
    setNotice("");
    try {
      await replayApi.setTracking(enabled);
      await refresh();
      setNotice(
        enabled
          ? "Replay history is on."
          : "Replay history is paused. Your saved Replay stays on this device.",
      );
    } catch {
      setNotice("Tracking settings couldn’t be saved. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  async function clear() {
    setBusy(true);
    try {
      await replayApi.clear();
      setConfirmClear(false);
      await refresh();
      setNotice("Replay listening history cleared.");
    } catch {
      setNotice("History couldn’t be cleared. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="replay-page">
      <header className="replay-page-heading">
        <div>
          <h1 className="replay-wordmark">
            Replay<span>↻</span>
          </h1>
        </div>
        <button
          className="replay-refresh"
          disabled={loading || busy}
          onClick={() => void refresh()}
          aria-label="Refresh Replay"
        >
          <RefreshCw size={18} />
        </button>
      </header>
      <div className="replay-periods" role="group" aria-label="Replay period">
        {(["week", "month", "year", "all", "custom"] as Period[]).map(
          (value) => (
            <button
              key={value}
              aria-pressed={period === value}
              onClick={() => setPeriod(value)}
            >
              {
                {
                  week: "Week",
                  month: "Month",
                  year: "Year",
                  all: "All time",
                  custom: "Custom",
                }[value]
              }
            </button>
          ),
        )}
      </div>
      {period === "custom" && (
        <div className="replay-dates">
          <label>
            From
            <input
              type="date"
              value={from}
              max={until}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label>
            Through
            <input
              type="date"
              value={until}
              min={from}
              max={localDate(new Date())}
              onChange={(event) => setUntil(event.target.value)}
            />
          </label>
        </div>
      )}
      {error && (
        <div className="replay-error" role="alert">
          {error}
          <button onClick={() => void refresh()}>Try again</button>
        </div>
      )}
      <section
        className={`replay-hero ${bannerArtwork ? "has-artwork" : ""}`}
        aria-busy={loading}
      >
        {bannerArtwork && (
          <img
            className="replay-banner-background"
            src={bannerArtwork}
            alt=""
          />
        )}
        <div className="replay-hero-aura" aria-hidden="true" />
        <div className="replay-hero-copy">
          <h2>
            Play it
            <br />
            back.
          </h2>
          <button
            className="replay-button primary"
            disabled={!ready}
            onClick={() => openReplay()}
          >
            <CirclePlay size={20} />
            {loading ? "Loading…" : "Watch your Replay"}
          </button>
          {!tracks.length && (
            <button className="replay-browse" onClick={onSongs}>
              Choose your music
              <ArrowUpRight size={16} />
            </button>
          )}
        </div>
        {bannerTrack ? (
          <div
            className={`replay-banner-track ${isPlaying && bannerTrack.id === currentTrackId ? "is-playing" : ""}`}
          >
            <Cover
              keys={[bannerTrack.artworkKey]}
              className="replay-banner-art"
            />
            <div className="replay-banner-song">
              <strong title={bannerTrack.title}>{bannerTrack.title}</strong>
              <span>{bannerTrack.artist}</span>
            </div>
            <button
              className="replay-banner-play"
              aria-label={`${isPlaying && bannerTrack.id === currentTrackId ? "Pause" : "Play"} ${bannerTrack.title}`}
              onClick={() => onPlay(bannerTrack.id)}
            >
              {isPlaying && bannerTrack.id === currentTrackId ? (
                <Pause size={22} />
              ) : (
                <Play size={22} fill="currentColor" />
              )}
            </button>
            <span className="replay-banner-equalizer" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
          </div>
        ) : (
          <div className="replay-banner-empty" aria-hidden="true">
            <AudioLines size={100} />
          </div>
        )}
      </section>
      {!isTauri() && (
        <p className="replay-local-note">
          Listening history is recorded in the MichoPlay app. Open the app to
          see your personal Replay.
        </p>
      )}
      {recap && !recap.trackingEnabled && (
        <div className="replay-local-note">
          <ShieldCheck size={18} />
          Replay history is paused.
          <button disabled={busy} onClick={() => void tracking(true)}>
            Turn it on
          </button>
        </div>
      )}
      <section
        className="replay-stats"
        aria-label="Listening totals"
        aria-busy={loading}
      >
        {[
          {
            icon: Clock3,
            value: recap ? number(minutes(recap)) : "—",
            label: "Minutes",
          },
          {
            icon: Headphones,
            value: recap ? number(recap.totalPlays) : "—",
            label: "Plays",
          },
          {
            icon: Disc3,
            value: recap ? number(recap.uniqueTracks) : "—",
            label: "Songs",
          },
          {
            icon: AudioLines,
            value: recap ? number(recap.uniqueArtists) : "—",
            label: "Artists",
          },
        ].map(({ icon: Icon, value, label }) => (
          <div key={label}>
            <Icon size={19} />
            <strong>{loading ? "…" : value}</strong>
            <span>{label}</span>
          </div>
        ))}
      </section>
      {recap && (
        <>
          <div className="replay-section-heading">
            <div>
              <h2>Stories</h2>
            </div>
            <span>
              {stories.length} / {storyRegistry.length}
            </span>
          </div>
          <div className="replay-chapters">
            {storyRegistry.map((story, i) => {
              const unlocked = stories.some((item) => item.id === story.id);
              const genreMissing =
                story.id === "genres" &&
                recap.totalPlays >= story.minPlays &&
                !recap.topGenres.length;
              return (
                <button
                  key={story.id}
                  className={`replay-chapter chapter-${story.id} ${unlocked ? "" : "locked"}`}
                  disabled={!unlocked || !ready}
                  onClick={() => openReplay(story.id)}
                >
                  <span className="replay-chapter-icon">
                    {unlocked ? (
                      <span>{String(i + 1).padStart(2, "0")}</span>
                    ) : (
                      <LockKeyhole size={18} />
                    )}
                  </span>
                  <strong>{story.title}</strong>
                  {!unlocked && (
                    <small>
                      {genreMissing
                        ? "Add genre tags to your songs"
                        : `${number(story.minPlays)} plays to unlock`}
                    </small>
                  )}
                  {unlocked && <ChevronRight size={17} />}
                </button>
              );
            })}
          </div>
          {recap.topTracks.length > 0 && (
            <section className="replay-on-repeat">
              <Cover keys={recap.topTracks.map((track) => track.artworkKey)} />
              <div>
                <h2>On Repeat</h2>
              </div>
              <button
                className="replay-button primary"
                disabled={!ready}
                onClick={() =>
                  onPlayTop(
                    recap.topTracks.flatMap((track) =>
                      track.trackId === null ? [] : [track.trackId],
                    ),
                  )
                }
              >
                <Play size={16} fill="currentColor" />
                Play top songs
              </button>
            </section>
          )}
          <div className="replay-rankings">
            <RankList
              title="Top songs"
              items={recap.topTracks}
              kind="track"
              onPlay={onPlay}
            />
            <RankList
              title="Top artists"
              items={recap.topArtists}
              kind="artist"
              onPlay={onPlay}
            />
          </div>
          <div className="replay-insights">
            <section className="replay-rhythm">
              <span className="replay-insight-icon">
                <AudioLines size={22} />
              </span>
              <h2>Listening hours</h2>
              <div
                className="replay-hour-chart"
                role="img"
                aria-label={
                  recap.totalListenedMs
                    ? `Listening by hour. Most listening at ${favoriteHour(recap)}.`
                    : "Your listening hours will appear here."
                }
              >
                {recap.hours.map((ms, hour) => (
                  <span
                    key={hour}
                    title={`${hour}:00 — ${number(Math.floor(ms / 60000))} minutes`}
                    style={{
                      height: `${Math.max(5, (ms / Math.max(1, ...recap.hours)) * 100)}%`,
                    }}
                  />
                ))}
              </div>
              <div className="replay-chart-labels">
                <span>Midnight</span>
                <span>Noon</span>
                <span>Midnight</span>
              </div>
              <p>
                {recap.totalListenedMs ? (
                  <>
                    Most listening at <strong>{favoriteHour(recap)}</strong>.
                  </>
                ) : (
                  "Listening hours appear as you play music."
                )}
              </p>
            </section>
            <section className="replay-milestone">
              <Trophy size={24} />
              <h2>Milestones</h2>
              <strong>
                {number(recap.longestStreak)} <span>day streak</span>
              </strong>
              <p>
                {nextMilestone
                  ? `${number(nextMilestone - recap.totalPlays)} more plays until your ${number(nextMilestone)}-play milestone.`
                  : `${number(recap.totalPlays)} plays, and counting.`}
              </p>
              {nextMilestone && (
                <progress
                  aria-label={`Progress toward ${nextMilestone} plays`}
                  max={nextMilestone}
                  value={recap.totalPlays}
                />
              )}
              <small>
                {recap.totalPlays >= 100
                  ? personality(recap).name
                  : "Keep listening to unlock milestones."}
              </small>
            </section>
          </div>
          {(recap.topAlbums.length > 0 || recap.topGenres.length > 0) && (
            <div className="replay-rankings">
              <RankList
                title="Top albums"
                items={recap.topAlbums}
                kind="album"
                onPlay={onPlay}
              />
              <RankList
                title="Genres"
                items={recap.topGenres}
                kind="genre"
                onPlay={onPlay}
              />
            </div>
          )}
          <div className="replay-discovery">
            <Sparkles size={22} />
            <div>
              <strong>
                {number(recap.discoveredTracks)} songs discovered.
              </strong>
              <p>
                First qualified listens in this period. A play counts after 30
                seconds, or the full song if it’s shorter.
              </p>
            </div>
          </div>
        </>
      )}
      <footer className="replay-privacy">
        <div>
          <ShieldCheck size={22} />
          <span>
            <strong>Listening history</strong>
            <small>
              Listening history stays on this device. No account, no uploads.
              {recap?.firstListenedAt
                ? ` Recording since ${new Date(recap.firstListenedAt).toLocaleDateString()}.`
                : ""}
            </small>
          </span>
        </div>
        <div className="replay-privacy-actions">
          <label>
            <input
              type="checkbox"
              checked={recap?.trackingEnabled ?? true}
              disabled={!isTauri() || busy || !ready}
              onChange={(event) => void tracking(event.target.checked)}
            />
            Record Replay listening
          </label>
          <button
            disabled={!isTauri() || busy || !ready}
            onClick={() => setConfirmClear(true)}
          >
            <Trash2 size={14} />
            Clear Replay history
          </button>
        </div>
      </footer>
      <p role="status" className="replay-notice">
        {notice}
      </p>
      {watch && (
        <StoryPlayer
          data={watch.data}
          audio={watch.audio}
          onClose={() => setWatch(null)}
        />
      )}
      {confirmClear && (
        <dialog
          ref={confirmDialog}
          onKeyDown={(event) => event.stopPropagation()}
          className="replay-confirm"
          aria-label="Clear Replay history"
          onCancel={() => setConfirmClear(false)}
        >
          <h2>Start a new chapter?</h2>
          <p>
            This permanently clears your Replay listening history and rankings.
            Your music, playlists, and favorites stay in your library.
          </p>
          <div>
            <button
              autoFocus
              disabled={busy}
              onClick={() => setConfirmClear(false)}
            >
              Keep history
            </button>
            <button disabled={busy} onClick={() => void clear()}>
              {busy ? "Clearing…" : "Clear Replay history"}
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
}
