//! Offline listening ledger. Playback only sends bounded messages; SQLite runs on a worker.
use crate::{AppState, Track};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    path::Path,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc::{sync_channel, SyncSender},
        Arc, Mutex,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager};

const ERROR: &str = "Replay history couldn’t be read. Please try again.";
pub(crate) fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

#[derive(Clone)]
struct Session {
    id: String,
    track: Track,
    started: i64,
    ended: i64,
    listened: u64,
    completed: bool,
    skipped: bool,
    buckets: BTreeMap<i64, u64>,
}
struct Write {
    generation: u64,
    session: Session,
    acknowledged: Option<SyncSender<()>>,
}
#[derive(Default)]
pub(crate) struct Tracker {
    sender: Option<SyncSender<Write>>,
    enabled: Arc<AtomicBool>,
    generation: Arc<AtomicU64>,
    active: Option<Session>,
    last: Option<(Instant, u64)>,
    last_persist: Option<Instant>,
}
impl Tracker {
    pub(crate) fn start(&mut self, track: &Track) {
        self.finish(false);
        if self.sender.is_none() || !self.enabled.load(Ordering::Acquire) {
            return;
        }
        static SERIAL: AtomicU64 = AtomicU64::new(0);
        let now = now_ms();
        self.active = Some(Session {
            id: format!("{}-{}", now, SERIAL.fetch_add(1, Ordering::Relaxed)),
            track: track.clone(),
            started: now,
            ended: now,
            listened: 0,
            completed: false,
            skipped: false,
            buckets: BTreeMap::new(),
        });
        self.last = Some((Instant::now(), 0));
        self.last_persist = None;
    }
    // Position deltas reject seeks; monotonic elapsed time rejects suspended/idle time.
    pub(crate) fn observe(&mut self, position: u64, playing: bool, ended: bool) {
        let now = Instant::now();
        if let (Some(session), Some((last, previous))) = (&mut self.active, self.last) {
            let elapsed = now.duration_since(last).as_millis() as u64;
            let delta = if ended {
                session
                    .track
                    .duration_ms
                    .saturating_sub(previous)
                    .min(elapsed.saturating_add(250))
            } else {
                position
                    .saturating_sub(previous)
                    .min(elapsed.saturating_add(250))
            };
            if playing && elapsed < 5_000 && delta > 0 {
                session.listened += delta;
                let end = now_ms();
                let mut start = end - delta as i64;
                while start < end {
                    let minute = start.div_euclid(60_000) * 60_000;
                    let until = end.min(minute + 60_000);
                    *session.buckets.entry(minute).or_default() += (until - start) as u64;
                    start = until;
                }
                session.ended = end;
            }
        }
        self.last = Some((now, position));
        if self
            .last_persist
            .is_none_or(|last| now.duration_since(last) >= Duration::from_secs(10))
        {
            self.persist();
        }
    }
    pub(crate) fn rebase(&mut self, position: u64) {
        self.last = Some((Instant::now(), position));
    }
    fn persist(&mut self) {
        if let (Some(sender), Some(session)) = (&self.sender, &self.active) {
            // Called from the control thread, never from the real-time audio callback.
            let _ = sender.send(Write {
                generation: self.generation.load(Ordering::Acquire),
                session: session.clone(),
                acknowledged: None,
            });
            self.last_persist = Some(Instant::now());
        }
    }
    pub(crate) fn flush_on_exit(&mut self) {
        if let (Some(sender), Some(session)) = (&self.sender, &self.active) {
            let (acknowledged, receiver) = sync_channel(1);
            if sender
                .send(Write {
                    generation: self.generation.load(Ordering::Acquire),
                    session: session.clone(),
                    acknowledged: Some(acknowledged),
                })
                .is_ok()
            {
                let _ = receiver.recv_timeout(Duration::from_secs(3));
            }
        }
    }
    pub(crate) fn finish(&mut self, completed: bool) {
        if let Some(session) = &mut self.active {
            session.completed = completed;
            session.skipped = !completed;
        }
        self.persist();
        self.active = None;
        self.last = None;
    }
    fn reset(&mut self) {
        self.active = None;
        self.last = None;
        self.generation.fetch_add(1, Ordering::AcqRel);
    }
}

pub(crate) struct ReplayStore {
    db: Mutex<Connection>,
    enabled: Arc<AtomicBool>,
    generation: Arc<AtomicU64>,
    failed: AtomicBool,
}
fn migrate(db: &Connection) -> rusqlite::Result<()> {
    let version: u32 = db.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    if version > 1 {
        return Err(rusqlite::Error::InvalidQuery);
    }
    db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS replay_settings(id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL);
    INSERT OR IGNORE INTO replay_settings VALUES(1,1);
    CREATE TABLE IF NOT EXISTS listening_sessions(id TEXT PRIMARY KEY, track_id INTEGER NOT NULL, title TEXT NOT NULL, artist TEXT NOT NULL, album TEXT NOT NULL, genre TEXT NOT NULL, artwork_key TEXT, started_at INTEGER NOT NULL, ended_at INTEGER NOT NULL, duration_ms INTEGER NOT NULL, listened_ms INTEGER NOT NULL, completed INTEGER NOT NULL, skipped INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS replay_sessions_time ON listening_sessions(started_at);
    CREATE INDEX IF NOT EXISTS replay_sessions_track ON listening_sessions(track_id);
    CREATE TABLE IF NOT EXISTS listening_buckets(session_id TEXT NOT NULL REFERENCES listening_sessions(id) ON DELETE CASCADE, minute INTEGER NOT NULL, listened_ms INTEGER NOT NULL, PRIMARY KEY(session_id, minute));
    CREATE INDEX IF NOT EXISTS replay_buckets_time ON listening_buckets(minute);
    PRAGMA user_version=1;")
}
fn persist(db: &mut Connection, s: &Session) -> rusqlite::Result<()> {
    let tx = db.transaction()?;
    tx.execute("INSERT INTO listening_sessions VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13) ON CONFLICT(id) DO UPDATE SET ended_at=excluded.ended_at,listened_ms=excluded.listened_ms,completed=excluded.completed,skipped=excluded.skipped", params![s.id,s.track.id,s.track.title,s.track.artist,s.track.album,s.track.genre,s.track.artwork_key,s.started,s.ended,s.track.duration_ms,s.listened,s.completed,s.skipped])?;
    for (minute, listened) in &s.buckets {
        tx.execute("INSERT INTO listening_buckets VALUES(?1,?2,?3) ON CONFLICT(session_id,minute) DO UPDATE SET listened_ms=excluded.listened_ms", params![s.id,minute,listened])?;
    }
    tx.commit()
}
pub(crate) fn initialize(app: &AppHandle, directory: &Path) -> Result<(), String> {
    let db = Connection::open(directory.join("replay.sqlite")).map_err(|_| ERROR)?;
    db.busy_timeout(Duration::from_secs(2)).map_err(|_| ERROR)?;
    migrate(&db).map_err(|_| ERROR)?;
    let enabled = Arc::new(AtomicBool::new(
        db.query_row("SELECT enabled FROM replay_settings WHERE id=1", [], |r| {
            r.get(0)
        })
        .map_err(|_| ERROR)?,
    ));
    let generation = Arc::new(AtomicU64::new(0));
    let store = Arc::new(ReplayStore {
        db: Mutex::new(db),
        enabled: enabled.clone(),
        generation: generation.clone(),
        failed: AtomicBool::new(false),
    });
    app.manage(store.clone());
    let (sender, receiver) = sync_channel::<Write>(128);
    {
        let state = app.state::<AppState>();
        let mut core = state.0.lock().map_err(|_| ERROR)?;
        core.replay = Tracker {
            sender: Some(sender),
            enabled,
            generation,
            ..Tracker::default()
        };
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        while let Ok(write) = receiver.recv() {
            if let Ok(mut db) = store.db.lock() {
                if write.generation != store.generation.load(Ordering::Acquire)
                    || !store.enabled.load(Ordering::Acquire)
                {
                    if let Some(ack) = write.acknowledged {
                        let _ = ack.send(());
                    }
                    continue;
                }
                let result = persist(&mut db, &write.session);
                store.failed.store(result.is_err(), Ordering::Release);
                let _ = handle.emit("listening-history-updated", ());
                if let Some(ack) = write.acknowledged {
                    let _ = ack.send(());
                }
            }
        }
    });
    // This is independent of the WebView and remains active during Android background playback.
    let handle = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(500));
        let state = handle.state::<AppState>();
        if let Ok(mut core) = state.0.lock() {
            core.snapshot();
        };
    });
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Ranked {
    track_id: Option<u64>,
    name: String,
    artist: String,
    artwork_key: Option<String>,
    plays: u64,
    listened_ms: u64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Activity {
    day: String,
    listened_ms: u64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Recap {
    start: i64,
    end: i64,
    tracking_enabled: bool,
    first_listened_at: Option<i64>,
    total_listened_ms: u64,
    total_plays: u64,
    unique_tracks: u64,
    unique_artists: u64,
    completed_plays: u64,
    skipped_plays: u64,
    discovered_tracks: u64,
    top_tracks: Vec<Ranked>,
    top_artists: Vec<Ranked>,
    top_albums: Vec<Ranked>,
    top_genres: Vec<Ranked>,
    activity: Vec<Activity>,
    hours: Vec<u64>,
    longest_streak: u64,
}
const PERIOD: &str = "WITH period AS (SELECT session_id, SUM(listened_ms) AS ms FROM listening_buckets WHERE minute >= ?1 AND minute < ?2 GROUP BY session_id), plays AS (SELECT s.*, p.ms, CASE WHEN p.ms >= CASE WHEN duration_ms>0 THEN MIN(30000,duration_ms) ELSE 30000 END THEN 1 ELSE 0 END AS qualified FROM listening_sessions s JOIN period p ON p.session_id=s.id) ";
fn recap(db: &Connection, start: i64, end: i64, enabled: bool) -> rusqlite::Result<Recap> {
    let sql = format!("{PERIOD} SELECT COALESCE(SUM(ms),0),COALESCE(SUM(qualified),0),COUNT(DISTINCT CASE WHEN qualified=1 THEN track_id END),COUNT(DISTINCT CASE WHEN qualified=1 AND artist!='Unknown artist' AND artist!='' THEN artist END),COALESCE(SUM(completed*qualified),0),COALESCE(SUM(skipped*qualified),0), COUNT(DISTINCT CASE WHEN qualified=1 AND NOT EXISTS(SELECT 1 FROM listening_sessions old WHERE old.track_id=plays.track_id AND old.started_at < ?1 AND old.listened_ms >= CASE WHEN old.duration_ms>0 THEN MIN(30000,old.duration_ms) ELSE 30000 END) THEN track_id END) FROM plays");
    let totals = db.query_row(&sql, params![start, end], |r| {
        Ok((
            r.get(0)?,
            r.get(1)?,
            r.get(2)?,
            r.get(3)?,
            r.get(4)?,
            r.get(5)?,
            r.get(6)?,
        ))
    })?;
    let ranked = |group: &str, name: &str, filter: &str| -> rusqlite::Result<Vec<Ranked>> {
        // All fragments are constants selected internally, never IPC input.
        let order = if group == "genre" {
            "SUM(ms) DESC,SUM(qualified) DESC"
        } else {
            "SUM(qualified) DESC,SUM(ms) DESC"
        };
        let sql = format!("{PERIOD} SELECT MIN(track_id),{name},MIN(artist),MIN(artwork_key),SUM(qualified),SUM(ms) FROM plays WHERE qualified=1 {filter} GROUP BY {group} ORDER BY {order},{name} COLLATE NOCASE ASC LIMIT 5");
        let mut stmt = db.prepare(&sql)?;
        let rows = stmt.query_map(params![start, end], |r| {
            Ok(Ranked {
                track_id: if group == "track_id" { r.get(0)? } else { None },
                name: r.get(1)?,
                artist: r.get(2)?,
                artwork_key: r.get(3)?,
                plays: r.get(4)?,
                listened_ms: r.get(5)?,
            })
        })?;
        rows.collect()
    };
    let mut stmt = db.prepare("SELECT strftime('%Y-%m-%d',minute/1000,'unixepoch','localtime'), SUM(listened_ms) FROM listening_buckets WHERE minute>=?1 AND minute<?2 GROUP BY 1 ORDER BY 1")?;
    let activity = stmt
        .query_map(params![start, end], |r| {
            Ok(Activity {
                day: r.get(0)?,
                listened_ms: r.get(1)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut longest = 0;
    let mut streak = 0;
    let mut previous = None;
    for day in &activity {
        let ordinal: i64 =
            db.query_row("SELECT CAST(julianday(?1) AS INTEGER)", [&day.day], |r| {
                r.get(0)
            })?;
        streak = if previous == Some(ordinal - 1) {
            streak + 1
        } else {
            1
        };
        longest = longest.max(streak);
        previous = Some(ordinal);
    }
    let mut hours = vec![0; 24];
    let mut stmt = db.prepare("SELECT CAST(strftime('%H',minute/1000,'unixepoch','localtime') AS INTEGER),SUM(listened_ms) FROM listening_buckets WHERE minute>=?1 AND minute<?2 GROUP BY 1")?;
    for row in stmt.query_map(params![start, end], |r| {
        Ok((r.get::<_, usize>(0)?, r.get::<_, u64>(1)?))
    })? {
        let (hour, ms) = row?;
        if hour < 24 {
            hours[hour] = ms;
        }
    }
    Ok(Recap {
        start,
        end,
        tracking_enabled: enabled,
        first_listened_at: db.query_row(
            "SELECT MIN(started_at) FROM listening_sessions WHERE listened_ms>0",
            [],
            |r| r.get(0),
        )?,
        total_listened_ms: totals.0,
        total_plays: totals.1,
        unique_tracks: totals.2,
        unique_artists: totals.3,
        completed_plays: totals.4,
        skipped_plays: totals.5,
        discovered_tracks: totals.6,
        top_tracks: ranked("track_id", "MIN(title)", "")?,
        top_artists: ranked(
            "artist",
            "artist",
            "AND artist!='Unknown artist' AND artist!=''",
        )?,
        top_albums: ranked(
            "album,artist",
            "album",
            "AND album!='Unknown album' AND album!=''",
        )?,
        top_genres: ranked("genre", "genre", "AND genre!=''")?,
        activity,
        hours,
        longest_streak: longest,
    })
}
#[tauri::command]
pub(crate) async fn replay_get(app: AppHandle, start: i64, end: i64) -> Result<Recap, String> {
    if start < 0
        || end <= start
        || end > now_ms() + 86_400_000
        || start % 60_000 != 0
        || end % 60_000 != 0
    {
        return Err("Choose a valid Replay date range.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.try_state::<Arc<ReplayStore>>().ok_or(
            "Replay storage is unavailable. Restart MichoPlay after checking available disk space.",
        )?;
        if store.failed.load(Ordering::Acquire) {
            return Err(
                "Replay couldn’t save recent listening activity. Check that app storage has space."
                    .into(),
            );
        }
        let db = store.db.lock().map_err(|_| ERROR)?;
        recap(&db, start, end, store.enabled.load(Ordering::Acquire)).map_err(|_| ERROR.to_owned())
    })
    .await
    .map_err(|_| ERROR.to_owned())?
}
#[tauri::command]
pub(crate) async fn replay_set_tracking(app: AppHandle, enabled: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let mut core = state.0.lock().map_err(|_| ERROR)?;
        let store = app.try_state::<Arc<ReplayStore>>().ok_or(
            "Replay storage is unavailable. Restart MichoPlay after checking available disk space.",
        )?;
        let db = store.db.lock().map_err(|_| ERROR)?;
        db.execute(
            "UPDATE replay_settings SET enabled=?1 WHERE id=1",
            [enabled],
        )
        .map_err(|_| ERROR)?;
        core.replay.reset();
        store.enabled.store(enabled, Ordering::Release);
        if enabled && core.is_playing {
            if let Some(track) = core
                .current_queue_index
                .and_then(|i| core.queue.get(i))
                .and_then(|id| core.track_indices.get(id))
                .map(|i| core.tracks[*i].track.clone())
            {
                core.replay.start(&track);
                let pos = core
                    .sink
                    .as_ref()
                    .map(|s| s.get_pos().as_millis() as u64)
                    .unwrap_or(0);
                core.replay.rebase(pos);
            }
        }
        Ok(())
    })
    .await
    .map_err(|_| ERROR.to_owned())?
}
#[tauri::command]
pub(crate) async fn replay_clear(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let mut core = state.0.lock().map_err(|_| ERROR)?;
        let store = app.try_state::<Arc<ReplayStore>>().ok_or(
            "Replay storage is unavailable. Restart MichoPlay after checking available disk space.",
        )?;
        let db = store.db.lock().map_err(|_| ERROR)?;
        db.execute("DELETE FROM listening_sessions", [])
            .map_err(|_| ERROR)?;
        core.replay.reset();
        if core.is_playing {
            if let Some(track) = core
                .current_queue_index
                .and_then(|i| core.queue.get(i))
                .and_then(|id| core.track_indices.get(id))
                .map(|i| core.tracks[*i].track.clone())
            {
                core.replay.start(&track);
                let pos = core
                    .sink
                    .as_ref()
                    .map(|s| s.get_pos().as_millis() as u64)
                    .unwrap_or(0);
                core.replay.rebase(pos);
            }
        }
        store.failed.store(false, Ordering::Release);
        let _ = app.emit("listening-history-updated", ());
        Ok(())
    })
    .await
    .map_err(|_| ERROR.to_owned())?
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ExportData {
    name: String,
    mime: String,
    data_base64: String,
}
#[tauri::command]
pub(crate) async fn replay_save_export(app: AppHandle, export: ExportData) -> Result<bool, String> {
    use base64::Engine;
    let extension = match export.mime.as_str() {
        "video/mp4" => "mp4",
        "video/webm" => "webm",
        "image/png" => "png",
        _ => return Err("This Replay format isn’t supported.".into()),
    };
    if export.name.len() > 100
        || !export.name.starts_with("MichoPlay-Replay-")
        || !export.name.ends_with(&format!(".{extension}"))
        || !export
            .name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'.')
        || export.data_base64.len() > 100_000_000
    {
        return Err("This Replay export is too large or has an invalid name.".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&export.data_base64)
        .map_err(|_| "Replay export data is invalid.")?;
    if bytes.is_empty() {
        return Err("Replay export is empty.".into());
    }
    #[cfg(target_os = "android")]
    {
        let plugin = app
            .state::<crate::MediaBridge>()
            .0
            .lock()
            .map_err(|_| ERROR)?
            .clone()
            .ok_or("Media storage is unavailable.")?;
        drop(bytes);
        #[derive(Deserialize)]
        struct Saved {
            saved: bool,
        }
        let result=plugin.run_mobile_plugin::<Saved>("saveReplayExport",serde_json::json!({"name":export.name,"mime":export.mime,"dataBase64":export.data_base64})).map_err(|_|"Replay couldn’t be saved to Downloads.".to_owned())?;
        Ok(result.saved)
    }
    #[cfg(not(target_os = "android"))]
    {
        use tauri_plugin_dialog::DialogExt;
        tauri::async_runtime::spawn_blocking(move || {
            let Some(file) = app
                .dialog()
                .file()
                .set_file_name(&export.name)
                .add_filter("Replay", &[extension])
                .blocking_save_file()
            else {
                return Ok(false);
            };
            let path = file
                .into_path()
                .map_err(|_| "Choose a local destination for Replay.")?;
            std::fs::write(path, bytes)
                .map_err(|_| "Replay couldn’t be saved. Choose a writable folder.".to_owned())?;
            Ok(true)
        })
        .await
        .map_err(|_| "Replay export was interrupted.".to_owned())?
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn track(id: u64, duration: u64) -> Track {
        serde_json::from_value(serde_json::json!({"id":id,"title":format!("Song {id}"),"artist":"Artist","album":"Album","releaseDate":"","genre":"Jazz","durationMs":duration,"addedAt":0,"folderPath":"","folderName":"","rootPath":"","folders":[],"artworkKey":null})).unwrap()
    }
    fn session(id: &str, track_id: u64, minute: i64, ms: u64, duration: u64) -> Session {
        Session {
            id: id.into(),
            track: track(track_id, duration),
            started: minute,
            ended: minute + ms as i64,
            listened: ms,
            completed: ms >= duration && duration > 0,
            skipped: false,
            buckets: BTreeMap::from([(minute, ms)]),
        }
    }
    fn db() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        migrate(&db).unwrap();
        db
    }
    #[test]
    fn ledger_upserts_are_idempotent_and_use_qualified_plays() {
        let mut db = db();
        let song = session("one", 1, 60_000, 30_000, 180_000);
        persist(&mut db, &song).unwrap();
        persist(&mut db, &song).unwrap();
        persist(&mut db, &session("short", 2, 60_000, 9_000, 10_000)).unwrap();
        persist(
            &mut db,
            &session("complete-short", 2, 60_000, 10_000, 10_000),
        )
        .unwrap();
        persist(&mut db, &session("unknown-duration", 3, 60_000, 1_000, 0)).unwrap();
        let r = recap(&db, 0, 120_000, true).unwrap();
        assert_eq!(r.total_listened_ms, 50_000);
        assert_eq!(r.total_plays, 2);
        assert_eq!(r.unique_tracks, 2);
        assert_eq!(r.completed_plays, 1);
        assert_eq!(r.top_genres[0].name, "Jazz");
    }
    #[test]
    fn period_boundaries_split_listening_and_discovery() {
        let mut db = db();
        let mut crossing = session("cross", 1, 60_000, 30_000, 180_000);
        crossing.listened = 70_000;
        crossing.buckets.insert(120_000, 40_000);
        persist(&mut db, &crossing).unwrap();
        let first = recap(&db, 60_000, 120_000, true).unwrap();
        let second = recap(&db, 120_000, 180_000, true).unwrap();
        assert_eq!(first.total_listened_ms, 30_000);
        assert_eq!(second.total_listened_ms, 40_000);
        assert_eq!(first.discovered_tracks, 1);
        assert_eq!(second.discovered_tracks, 0);
        assert_eq!(recap(&db, 180_000, 240_000, true).unwrap().total_plays, 0);
    }
    #[test]
    fn consecutive_calendar_days_make_a_streak_and_deleted_sessions_cascade() {
        let mut db = db();
        for (i, day) in [0, 1, 2, 4].into_iter().enumerate() {
            persist(
                &mut db,
                &session(
                    &format!("{i}"),
                    1,
                    1_700_000_000_000 / 60_000 * 60_000 + day * 86_400_000,
                    30_000,
                    180_000,
                ),
            )
            .unwrap();
        }
        assert_eq!(recap(&db, 0, i64::MAX, true).unwrap().longest_streak, 3);
        db.execute("DELETE FROM listening_sessions", []).unwrap();
        assert_eq!(recap(&db, 0, i64::MAX, true).unwrap().total_listened_ms, 0);
    }
    #[test]
    fn tracker_excludes_pauses_seeks_and_long_suspension() {
        let (sender, receiver) = sync_channel(128);
        let mut tracker = Tracker {
            sender: Some(sender),
            enabled: Arc::new(AtomicBool::new(true)),
            ..Tracker::default()
        };
        tracker.start(&track(1, 180_000));
        tracker.last = Some((Instant::now() - Duration::from_secs(1), 0));
        tracker.observe(1_000, true, false);
        assert_eq!(tracker.active.as_ref().unwrap().listened, 1_000);
        tracker.last = Some((Instant::now() - Duration::from_secs(1), 1_000));
        tracker.observe(1_000, false, false);
        assert_eq!(tracker.active.as_ref().unwrap().listened, 1_000);
        tracker.rebase(100_000);
        tracker.last = Some((Instant::now() - Duration::from_secs(1), 100_000));
        tracker.observe(101_000, true, false);
        assert_eq!(tracker.active.as_ref().unwrap().listened, 2_000);
        tracker.last = Some((Instant::now() - Duration::from_secs(90), 101_000));
        tracker.observe(170_000, true, false);
        assert_eq!(tracker.active.as_ref().unwrap().listened, 2_000);
        tracker.finish(false);
        let last = receiver.try_iter().last().unwrap();
        assert!(last.session.skipped);
        assert!(!last.session.completed);
    }
    #[test]
    fn repeat_starts_a_new_session_and_disabled_tracking_starts_none() {
        let (sender, receiver) = sync_channel(128);
        let mut tracker = Tracker {
            sender: Some(sender),
            enabled: Arc::new(AtomicBool::new(true)),
            ..Tracker::default()
        };
        tracker.start(&track(1, 1_000));
        tracker.last = Some((Instant::now() - Duration::from_secs(1), 0));
        tracker.observe(1_000, true, true);
        tracker.finish(true);
        tracker.start(&track(1, 1_000));
        let writes = receiver.try_iter().collect::<Vec<_>>();
        assert!(writes.last().unwrap().session.completed);
        assert_ne!(
            writes.last().unwrap().session.id,
            tracker.active.as_ref().unwrap().id
        );
        tracker.reset();
        tracker.enabled.store(false, Ordering::Release);
        tracker.start(&track(2, 1_000));
        assert!(tracker.active.is_none());
        assert_eq!(tracker.generation.load(Ordering::Acquire), 1);
    }
}
