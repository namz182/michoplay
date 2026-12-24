//! Account-owned listening outbox. The playback clock works without the WebView.
use crate::{AppState, Track};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::{path::Path, sync::{mpsc::{sync_channel, Receiver, SyncSender}, Mutex}, time::{Duration, Instant}};
use tauri::{AppHandle, Emitter, Manager, State};

const ERROR: &str = "Listening changes could not be saved. Please try syncing again.";
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Context {
    owner_id: String,
    device_id: String,
    timezone: String,
    playback_source: String,
    playlist_id: Option<String>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Event {
    id: String, owner_id: String, device_id: String, timezone: String,
    title: String, artist: String, started_at_ms: i64, ended_at_ms: i64,
    listened_ms: u64, duration_ms: u64, playback_source: String,
    playlist_id: Option<String>, repeated: bool,
}
struct Session { event: Event, track_id: u64 }
enum Write { Save(Event, bool), Barrier(SyncSender<bool>) }
#[derive(Default)]
pub(crate) struct Tracker {
    context: Option<Context>, active: Option<Session>, last: Option<(Instant, u64)>,
    previous: Option<(String, u64)>, persisted: Option<Instant>, sender: Option<SyncSender<Write>>,
}
impl Tracker {
    fn set_context(&mut self, context: Option<Context>, track: Option<&Track>, position: u64) {
        if self.context == context { return; }
        self.finish();
        if self.context.as_ref().map(|value| &value.owner_id) != context.as_ref().map(|value| &value.owner_id) { self.previous = None; }
        self.context = context;
        if let Some(track) = track { self.start(track, position); }
    }
    pub(crate) fn start(&mut self, track: &Track, position: u64) {
        self.finish();
        let Some(context) = self.context.clone() else { return };
        if self.sender.is_none() || track.duration_ms == 0 { return; }
        let now = crate::replay::now_ms();
        let repeated = self.previous.as_ref() == Some(&(context.owner_id.clone(), track.id));
        self.active = Some(Session { track_id: track.id, event: Event {
            id: uuid::Uuid::new_v4().to_string(), owner_id: context.owner_id, device_id: context.device_id,
            timezone: context.timezone, title: track.title.clone(), artist: track.artist.clone(),
            started_at_ms: now, ended_at_ms: now, listened_ms: 0, duration_ms: track.duration_ms,
            playback_source: context.playback_source, playlist_id: context.playlist_id, repeated,
        }});
        self.last = Some((Instant::now(), position)); self.persisted = None;
    }
    pub(crate) fn observe(&mut self, position: u64, playing: bool, ended: bool) {
        self.observe_at(Instant::now(), crate::replay::now_ms(), position, playing, ended);
    }
    fn observe_at(&mut self, now: Instant, wall: i64, position: u64, playing: bool, ended: bool) {
        if let (Some(session), Some((last, previous))) = (&mut self.active, self.last) {
            let elapsed = now.saturating_duration_since(last).as_millis() as u64;
            let advanced = if ended { session.event.duration_ms.saturating_sub(previous) } else { position.saturating_sub(previous) };
            if playing && elapsed <= 5000 && advanced <= elapsed.saturating_add(500) {
                session.event.listened_ms = session.event.listened_ms.saturating_add(advanced).min(session.event.duration_ms);
                session.event.ended_at_ms = wall;
            }
        }
        self.last = Some((now, position));
        if self.persisted.is_none_or(|last| now.saturating_duration_since(last) >= Duration::from_secs(5)) {
            self.checkpoint(); self.persisted = Some(now);
        }
        if ended { self.finish(); }
    }
    pub(crate) fn rebase(&mut self, position: u64) { self.last = Some((Instant::now(), position)); }
    fn checkpoint(&self) {
        if let (Some(sender), Some(session)) = (&self.sender, &self.active) { let _ = sender.send(Write::Save(session.event.clone(), false)); }
    }
    pub(crate) fn finish(&mut self) {
        if let Some(session) = self.active.take() {
            self.previous = Some((session.event.owner_id.clone(), session.track_id));
            if let Some(sender) = &self.sender { let _ = sender.send(Write::Save(session.event, true)); }
        }
        self.last = None;
    }
    /// Queues a durability barrier and hands back its receiver. Waiting is left
    /// to the caller so the player lock is never held across the write.
    fn barrier(&self) -> Result<Receiver<bool>, String> {
        self.checkpoint();
        let (sender, receiver) = sync_channel(1);
        self.sender.as_ref().ok_or(ERROR)?.send(Write::Barrier(sender)).map_err(|_| ERROR)?;
        Ok(receiver)
    }
}

/// Blocks until the queued writes land. Callers must have released the player
/// lock first: a stalled disk write would otherwise freeze playback commands
/// for the whole timeout.
fn await_barrier(receiver: Receiver<bool>) -> Result<(), String> {
    if receiver.recv_timeout(Duration::from_secs(4)).map_err(|_| ERROR)? { Ok(()) } else { Err(ERROR.into()) }
}
struct Store(Mutex<Connection>);
fn migrate(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch("PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS cloud_events(id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, payload TEXT NOT NULL, finalized INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS cloud_events_owner ON cloud_events(owner_id, finalized); UPDATE cloud_events SET finalized=1 WHERE finalized=0;")
}
fn save(db: &Connection, event: &Event, finalized: bool) -> rusqlite::Result<()> {
    if event.listened_ms < 1000 && finalized { db.execute("DELETE FROM cloud_events WHERE id=?1", [&event.id])?; return Ok(()); }
    let payload = serde_json::to_string(event).map_err(|_| rusqlite::Error::InvalidQuery)?;
    db.execute("INSERT INTO cloud_events VALUES(?1,?2,?3,?4) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, finalized=excluded.finalized", params![event.id,event.owner_id,payload,finalized])?;
    Ok(())
}
pub(crate) fn initialize(app: &AppHandle, directory: &Path) -> Result<(), String> {
    let db = Connection::open(directory.join("cloud-listening.sqlite")).map_err(|_| ERROR)?;
    db.busy_timeout(Duration::from_secs(2)).map_err(|_| ERROR)?;
    migrate(&db).map_err(|_| ERROR)?;
    let worker = Connection::open(directory.join("cloud-listening.sqlite")).map_err(|_| ERROR)?;
    worker.busy_timeout(Duration::from_secs(2)).map_err(|_| ERROR)?;
    app.manage(Store(Mutex::new(db)));
    let (sender, receiver) = sync_channel(128);
    app.state::<AppState>().0.lock().map_err(|_| ERROR)?.cloud_listening.sender = Some(sender);
    let handle = app.clone();
    std::thread::spawn(move || {
        let mut pending = Vec::new();
        while let Ok(write) = receiver.recv() {
            let notify;
            match write {
                Write::Save(event, finalized) => { notify = finalized; pending.push((event, finalized)); }
                Write::Barrier(ack) => { let _ = ack.send(drain(&worker, &mut pending)); continue; }
            }
            if drain(&worker, &mut pending) && notify { let _ = handle.emit("cloud-listening-updated", ()); }
        }
    });
    Ok(())
}
fn drain(db: &Connection, pending: &mut Vec<(Event, bool)>) -> bool {
    while let Some((event, finalized)) = pending.first() {
        if save(db, event, *finalized).is_err() { return false; }
        pending.remove(0);
    }
    true
}
#[tauri::command]
pub(crate) fn listening_set_context(context: Option<Context>, state: State<'_, AppState>) -> Result<(), String> {
    if let Some(context) = &context {
        if context.owner_id.is_empty() || context.owner_id.len()>128 || uuid::Uuid::parse_str(&context.device_id).is_err() || context.timezone.len()>64 || !["library","playlist","favorites","discovery","queue","unknown"].contains(&context.playback_source.as_str()) { return Err("The listening account is unavailable.".into()); }
    }
    let receiver = {
        let mut core = state.0.lock().map_err(|_| ERROR)?;
        core.track_listening();
        let track = core.current_queue_index.and_then(|index| core.queue.get(index)).and_then(|id| core.tracks.iter().find(|item| item.track.id == *id)).map(|item| item.track.clone());
        let position = core.sink.as_ref().map(|sink| sink.get_pos().as_millis() as u64).unwrap_or(0);
        core.cloud_listening.set_context(context, track.as_ref(), position);
        core.cloud_listening.barrier()?
    };
    await_barrier(receiver)
}
#[tauri::command]
pub(crate) async fn listening_pending(owner_id: String, state: State<'_, AppState>, app: AppHandle) -> Result<Vec<serde_json::Value>, String> {
    let receiver = { let core = state.0.lock().map_err(|_| ERROR)?; core.cloud_listening.barrier()? };
    // The barrier wait and the SQLite read both block, so keep them off the
    // async runtime's worker threads.
    tauri::async_runtime::spawn_blocking(move || {
        await_barrier(receiver)?;
        let db = app.state::<Store>();
        let db = db.0.lock().map_err(|_| ERROR)?;
        let mut query = db.prepare("SELECT payload FROM cloud_events WHERE owner_id=?1 AND finalized=1 ORDER BY rowid LIMIT 100").map_err(|_| ERROR)?;
        let rows = query.query_map([owner_id], |row| row.get::<_, String>(0)).map_err(|_| ERROR)?;
        rows.map(|row| row.map_err(|_| ERROR.to_owned()).and_then(|value| serde_json::from_str(&value).map_err(|_| ERROR.to_owned()))).collect()
    }).await.map_err(|_| ERROR.to_owned())?
}
#[tauri::command]
pub(crate) fn listening_acknowledge(owner_id: String, ids: Vec<String>, app: AppHandle) -> Result<(), String> {
    if ids.len()>100 { return Err(ERROR.into()); }
    let db = app.state::<Store>(); let db = db.0.lock().map_err(|_| ERROR)?;
    for id in ids { db.execute("DELETE FROM cloud_events WHERE owner_id=?1 AND id=?2 AND finalized=1", params![owner_id,id]).map_err(|_| ERROR)?; }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn context(owner: &str) -> Context { Context { owner_id: owner.into(), device_id: uuid::Uuid::new_v4().to_string(), timezone:"UTC".into(), playback_source:"library".into(), playlist_id:None } }
    #[test]
    fn background_clock_captures_owner_and_splits_on_account_switch() {
        let (sender, receiver)=sync_channel(128);
        let mut tracker=Tracker { sender:Some(sender), ..Tracker::default() };
        let mut track=Track { id:1,path:String::new(),title:"Song".into(),artist:"Artist".into(),album:String::new(),release_date:String::new(),genre:String::new(),duration_ms:180000,added_at:0,folder_path:String::new(),folder_name:String::new(),root_path:String::new(),folders:vec![],artwork_key:None,has_lyrics:false }; track.duration_ms=180000;
        tracker.set_context(Some(context("first")),Some(&track),0);
        let start=tracker.last.unwrap().0;
        tracker.observe_at(start+Duration::from_secs(2),2000,2000,true,false);
        tracker.set_context(Some(context("second")),Some(&track),2000);
        let start=tracker.last.unwrap().0;
        tracker.observe_at(start+Duration::from_secs(3),5000,5000,true,false);
        tracker.finish();
        let final_events:Vec<_>=receiver.try_iter().filter_map(|write| if let Write::Save(event,true)=write {Some(event)} else {None}).collect();
        assert_eq!(final_events.len(),2); assert_eq!(final_events[0].owner_id,"first"); assert_eq!(final_events[0].listened_ms,2000); assert_eq!(final_events[1].owner_id,"second"); assert_eq!(final_events[1].listened_ms,3000);
    }
    #[test]
    fn outbox_recovers_partial_sessions_without_overwriting_other_accounts() {
        let db=Connection::open_in_memory().unwrap(); migrate(&db).unwrap();
        let event=Event { id:uuid::Uuid::new_v4().to_string(),owner_id:"first".into(),device_id:"device".into(),timezone:"UTC".into(),title:"Song".into(),artist:"Artist".into(),started_at_ms:0,ended_at_ms:3000,listened_ms:3000,duration_ms:180000,playback_source:"library".into(),playlist_id:None,repeated:false };
        save(&db,&event,false).unwrap(); migrate(&db).unwrap();
        assert_eq!(db.query_row("SELECT finalized FROM cloud_events WHERE owner_id='first'",[],|row| row.get::<_,bool>(0)).unwrap(),true);
        assert_eq!(db.execute("DELETE FROM cloud_events WHERE owner_id='second' AND id=?1",[event.id]).unwrap(),0);
    }
}
