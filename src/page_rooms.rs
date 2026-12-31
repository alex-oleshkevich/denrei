use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use denrei_document::{load, write};
use laravel::container::singleton;
use laravel::str::Uuid;
use laravel::task;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::Notify;
use tokio::sync::broadcast::{self, Receiver, Sender};
use tokio::time::{Instant, sleep, sleep_until};
use yrs::block::ClientID;
use yrs::sync::awareness::AwarenessUpdateEntry;
use yrs::sync::{Awareness, AwarenessUpdate, Message, SyncMessage};
use yrs::updates::decoder::Decode;
use yrs::updates::encoder::Encode;
use yrs::{Doc, ReadTxn, StateVector, StickyIndex, Transact, TransactionMut, Update, XmlFragmentRef};

use crate::actions::pages::{
    MAX_BODY_CHARS, MAX_STATE_BYTES, StoredDocument, open_page_document, save_page_document, stored_page_document,
};
use crate::hub::lock;

const SAVE_AFTER_QUIET: Duration = Duration::from_secs(1);
const SAVE_AT_LEAST_EVERY: Duration = Duration::from_secs(5);
const LAST_SAVE_ATTEMPTS: usize = 3;
const LAST_SAVE_RETRY_AFTER: Duration = Duration::from_secs(1);
const FRAMES_PER_ROOM: usize = 256;
// The largest a browser sends is about 600: the cursor and its last selection, two positions each.
const MAX_AWARENESS_BYTES: usize = 1024;
// Longer than the editor's fade of a changed text.
const AGENT_CURSOR_FOR: Duration = Duration::from_secs(4);

/// What an agent wrote in a page, for open tabs to show.
#[derive(Serialize, Deserialize)]
pub struct AgentEdit {
    pub user_id: Uuid,
    pub ranges: Vec<Range<StickyIndex>>,
}

#[derive(Clone, Copy)]
pub enum Ending {
    Trashed,
    Replaced,
    Restarting,
    Unmergeable,
}

pub enum Outgoing {
    Frame { from: u64, bytes: Vec<u8> },
    Saving(bool),
    Stored(bool),
    End(Ending),
}

struct State {
    awareness: Awareness,
    /// Yjs client id to the socket and user that set its cursor.
    cursors: HashMap<ClientID, (u64, Uuid)>,
    sockets: usize,
    /// Counts of the edits accepted and of those in the last save.
    edits: u64,
    saved_edits: u64,
    editor_ids: HashSet<Uuid>,
    /// Who typed the text that the running save writes.
    saving_ids: HashSet<Uuid>,
    revision: i64,
    is_too_long: bool,
    is_save_failing: bool,
    is_closed: bool,
}

impl State {
    fn is_dirty(&self) -> bool {
        self.edits != self.saved_edits
    }
}

pub struct Snapshot {
    pub state: Vec<u8>,
    pub body: String,
    /// Who typed since the last save.
    pub editor_ids: Vec<Uuid>,
    pub edits: u64,
}

pub struct Room {
    pub workspace_id: Uuid,
    pub page_id: Uuid,
    pub document_id: Uuid,
    doc: Doc,
    fragment: XmlFragmentRef,
    state: Mutex<State>,
    outbox: Sender<Arc<Outgoing>>,
    changed: Notify,
    saving: tokio::sync::Mutex<()>,
}

pub struct Seat {
    pub room: Arc<Room>,
    pub socket_id: u64,
    pub frames: Receiver<Arc<Outgoing>>,
}

#[derive(Default)]
struct Registry {
    rooms: Mutex<HashMap<Uuid, Arc<Room>>>,
    last_socket_id: AtomicU64,
}

#[derive(Clone)]
pub struct Rooms(Arc<Registry>);

#[singleton]
async fn rooms() -> laravel::Result<Rooms> {
    Ok(Rooms(Arc::default()))
}

pub fn yrs_document(state: &[u8]) -> laravel::Result<(Doc, XmlFragmentRef)> {
    let doc = Doc::new();
    let fragment = doc.get_or_insert_xml_fragment("default");
    doc.transact_mut().apply_update(Update::decode_v1(state)?)?;

    Ok((doc, fragment))
}

pub fn is_over_limit(doc: &Doc, fragment: &XmlFragmentRef) -> bool {
    write(&load(fragment, &doc.transact())).chars().count() > MAX_BODY_CHARS
}

fn has_changes(txn: &TransactionMut) -> bool {
    !txn.delete_set().is_empty() || txn.before_state() != txn.after_state()
}

fn apply_validated(txn: &mut TransactionMut<'_>, update: &[u8]) -> laravel::Result<bool> {
    let incoming = Update::decode_v1(update)?;
    let snapshot = txn.encode_state_as_update_v1(&StateVector::default());
    let (candidate, fragment) = yrs_document(&snapshot)?;
    candidate.transact_mut().apply_update(incoming)?;
    let candidate = candidate.transact();
    if candidate.has_missing_updates()
        || candidate.encode_state_as_update_v1(&StateVector::default()).len() > MAX_STATE_BYTES
        || write(&load(&fragment, &candidate)).contains('\0')
    {
        return Ok(false);
    }

    txn.apply_update(Update::decode_v1(update)?)?;
    Ok(true)
}

impl Room {
    async fn new(workspace_id: Uuid, page_id: Uuid, stored: StoredDocument) -> laravel::Result<Self> {
        let StoredDocument { id, state, revision } = stored;
        let (doc, fragment, is_too_long) = task::spawn_blocking(move || {
            let (doc, fragment) = yrs_document(&state)?;
            let is_too_long = is_over_limit(&doc, &fragment);

            Ok::<_, laravel::Error>((doc, fragment, is_too_long))
        })
        .await??;

        Ok(Self {
            workspace_id,
            page_id,
            document_id: id,
            state: Mutex::new(State {
                awareness: Awareness::new(doc.clone()),
                cursors: HashMap::new(),
                sockets: 0,
                edits: 0,
                saved_edits: 0,
                editor_ids: HashSet::new(),
                saving_ids: HashSet::new(),
                revision,
                is_too_long,
                is_save_failing: false,
                is_closed: false,
            }),
            doc,
            fragment,
            outbox: broadcast::channel(FRAMES_PER_ROOM).0,
            changed: Notify::new(),
            saving: tokio::sync::Mutex::new(()),
        })
    }

    fn state(&self) -> MutexGuard<'_, State> {
        lock(&self.state)
    }

    fn send(&self, outgoing: Outgoing) {
        // Nobody listens once the last socket is gone.
        let _ = self.outbox.send(Arc::new(outgoing));
    }

    pub fn revision(&self) -> i64 {
        self.state().revision
    }

    pub fn is_too_long(&self) -> bool {
        self.state().is_too_long
    }

    pub fn is_save_failing(&self) -> bool {
        self.state().is_save_failing
    }

    fn forget_edits(&self) {
        let mut state = self.state();
        state.saved_edits = state.edits;
    }

    fn is_closed_unsaved(&self) -> bool {
        let state = self.state();
        state.is_closed && state.is_dirty()
    }

    pub fn greeting(&self) -> laravel::Result<[Vec<u8>; 2]> {
        let state_vector = self.doc.transact().state_vector();

        Ok([
            Message::Sync(SyncMessage::SyncStep1(state_vector)).encode_v1(),
            Message::Awareness(self.state().awareness.update()?).encode_v1(),
        ])
    }

    /// Handles one y-protocols message and returns the reply, or `None` when it cannot be read.
    pub fn receive(&self, socket_id: u64, user_id: Uuid, bytes: &[u8]) -> Option<Option<Vec<u8>>> {
        match Message::decode_v1(bytes).ok()? {
            // An answer would confirm edits that a closed room dropped.
            Message::Sync(SyncMessage::SyncStep1(_)) if self.state().is_closed => Some(None),
            Message::Sync(SyncMessage::SyncStep1(state_vector)) => {
                let update = self.doc.transact().encode_state_as_update_v1(&state_vector);

                Some(Some(Message::Sync(SyncMessage::SyncStep2(update)).encode_v1()))
            }
            Message::Sync(SyncMessage::SyncStep2(update) | SyncMessage::Update(update)) => {
                self.apply(socket_id, user_id, &update)?;

                Some(None)
            }
            Message::Awareness(update) if bytes.len() <= MAX_AWARENESS_BYTES => {
                self.set_cursor(socket_id, user_id, update)?;

                Some(None)
            }
            Message::Awareness(_) | Message::Auth(_) | Message::AwarenessQuery | Message::Custom(..) => None,
        }
    }

    fn apply(&self, socket_id: u64, user_id: Uuid, update: &[u8]) -> Option<()> {
        let bytes = {
            let mut txn = self.doc.transact_mut();
            // The browser keeps the edit and sends it again to the room it joins next.
            if self.state().is_closed {
                return Some(());
            }
            if !apply_validated(&mut txn, update).ok()? {
                return None;
            }
            if !has_changes(&txn) {
                return Some(());
            }

            let mut state = self.state();
            state.edits += 1;
            state.editor_ids.insert(user_id);
            txn.encode_update_v1()
        };

        self.send(Outgoing::Frame {
            from: socket_id,
            bytes: Message::Sync(SyncMessage::Update(bytes)).encode_v1(),
        });
        self.changed.notify_one();

        Some(())
    }

    /// A socket sets only its own client's cursor, and the server says whose it is.
    fn set_cursor(&self, socket_id: u64, user_id: Uuid, mut update: AwarenessUpdate) -> Option<()> {
        let mut state = self.state();
        let own = state
            .cursors
            .iter()
            .find_map(|(client_id, owner)| (owner.0 == socket_id).then_some(*client_id));
        let client_id = match own {
            Some(client_id) => client_id,
            None => {
                let client_id = *update.clients.keys().next().filter(|_| update.clients.len() == 1)?;
                if state.cursors.get(&client_id).is_some_and(|owner| owner.1 != user_id) {
                    return Some(());
                }
                client_id
            }
        };
        let Some(mut entry) = update.clients.remove(&client_id) else {
            return Some(());
        };
        let sent: Value = serde_json::from_str(&entry.json).ok()?;
        if !sent.is_null() {
            entry.json = json!({ "user_id": user_id, "cursor": sent.get("cursor") })
                .to_string()
                .into();
        }
        state.cursors.insert(client_id, (socket_id, user_id));
        // The server counts: a client's own clock may be behind, which `yrs` ignores, or at the end of its range.
        entry.clock = state.awareness.meta(client_id).map_or(0, |(clock, _)| clock) + 1;

        let accepted = state
            .awareness
            .apply_update_summary(AwarenessUpdate {
                clients: HashMap::from([(client_id, entry)]),
            })
            .ok()?;
        if accepted.is_some() {
            self.send_cursors(socket_id, &state.awareness, &[client_id]);
        }

        Some(())
    }

    fn send_cursors(&self, from: u64, awareness: &Awareness, client_ids: &[ClientID]) {
        if let Ok(update) = awareness.update_with_clients(client_ids.iter().copied()) {
            self.send(Outgoing::Frame {
                from,
                bytes: Message::Awareness(update).encode_v1(),
            });
        }
    }

    fn remove_cursor(&self, socket_id: u64) {
        let mut state = self.state();
        let Some(client_id) = state
            .cursors
            .iter()
            .find_map(|(client_id, owner)| (owner.0 == socket_id).then_some(*client_id))
        else {
            return;
        };
        state.cursors.remove(&client_id);
        state.awareness.remove_state(client_id);
        self.send_cursors(socket_id, &state.awareness, &[client_id]);
    }

    /// Each changed place gets a cursor of its own in the room's awareness, which leaves after a while.
    fn show_agent_edit(self: &Arc<Self>, edit: AgentEdit) {
        let count = edit.ranges.len();
        let clients: HashMap<ClientID, AwarenessUpdateEntry> = edit
            .ranges
            .into_iter()
            .enumerate()
            .map(|(index, range)| {
                let state = json!({
                    "user_id": edit.user_id,
                    "cursor": { "anchor": range.start, "head": range.end },
                    "change": { "has_caret": index + 1 == count },
                });
                let entry = AwarenessUpdateEntry {
                    clock: 1,
                    json: state.to_string().into(),
                };

                (ClientID::random(), entry)
            })
            .collect();
        let client_ids: Vec<ClientID> = clients.keys().copied().collect();
        {
            let mut state = self.state();
            if let Err(error) = state.awareness.apply_update(AwarenessUpdate { clients }) {
                tracing::error!(page_id = %self.page_id, %error, "could not show an agent edit");
                return;
            }
            self.send_cursors(0, &state.awareness, &client_ids);
        }

        let room = self.clone();
        task::spawn(async move {
            sleep(AGENT_CURSOR_FOR).await;
            let mut state = room.state();
            for client_id in &client_ids {
                state.awareness.remove_state(*client_id);
            }
            room.send_cursors(0, &state.awareness, &client_ids);
        });
    }

    pub async fn merge(self: &Arc<Self>, stored: Vec<u8>, revision: i64) -> laravel::Result<()> {
        let room = self.clone();
        task::spawn_blocking(move || {
            let bytes = {
                let mut txn = room.doc.transact_mut();
                let before = txn.state_vector();
                if !apply_validated(&mut txn, &stored)? {
                    // Another try would fail too. Open tabs keep their text to copy, and the page opens again as stored.
                    room.send(Outgoing::Stored(false));
                    room.forget_edits();
                    room.close(Ending::Unmergeable);
                    return Err(laravel::Error::msg("the merged page document is invalid or too large"));
                }
                has_changes(&txn).then(|| txn.encode_state_as_update_v1(&before))
            };
            {
                // Two merges of one room may finish out of order.
                let mut state = room.state();
                state.revision = state.revision.max(revision);
            }
            if let Some(bytes) = bytes {
                room.send(Outgoing::Frame {
                    from: 0,
                    bytes: Message::Sync(SyncMessage::Update(bytes)).encode_v1(),
                });
            }

            Ok(())
        })
        .await?
    }

    pub async fn encode(self: &Arc<Self>) -> laravel::Result<Snapshot> {
        let room = self.clone();

        let encoded = task::spawn_blocking(move || {
            // Typing waits while the transaction is open, so the slow write comes after it.
            let (state, document, editor_ids, edits) = {
                let txn = room.doc.transact();
                let mut state = room.state();
                let editor_ids = std::mem::take(&mut state.editor_ids);
                state.saving_ids.extend(editor_ids);
                (
                    txn.encode_state_as_update_v1(&StateVector::default()),
                    load(&room.fragment, &txn),
                    state.saving_ids.iter().copied().collect(),
                    state.edits,
                )
            };

            Snapshot {
                state,
                body: write(&document),
                editor_ids,
                edits,
            }
        })
        .await?;

        Ok(encoded)
    }

    pub async fn save(self: &Arc<Self>) -> laravel::Result<()> {
        let _turn = self.saving.lock().await;
        if !self.state().is_dirty() {
            return Ok(());
        }

        let saved = match save_page_document(self).await {
            Ok(saved) => saved,
            Err(error) => {
                tracing::error!(page_id = %self.page_id, error = %format_args!("{error:#}"), "page document save failed");
                let was_failing = std::mem::replace(&mut self.state().is_save_failing, true);
                if !was_failing {
                    self.send(Outgoing::Stored(false));
                }
                self.changed.notify_one();

                return Err(error);
            }
        };
        let Some(saved) = saved else {
            self.forget_edits();
            self.close(Ending::Replaced);
            return Ok(());
        };

        {
            let mut state = self.state();
            state.revision = saved.revision;
            state.saved_edits = saved.edits;
            // The body was not written, so the next save claims their files.
            if !saved.is_too_long {
                state.saving_ids.clear();
            }
            if std::mem::take(&mut state.is_save_failing) {
                self.send(Outgoing::Stored(true));
            }
            if state.is_too_long != saved.is_too_long {
                state.is_too_long = saved.is_too_long;
                self.send(Outgoing::Saving(!saved.is_too_long));
            }
        }
        if saved.is_trashed {
            self.close_to_edits(Ending::Trashed).await?;
        }

        Ok(())
    }

    /// Edits accepted before the close stay dirty until they are saved. Later ones are dropped, unconfirmed.
    async fn close_to_edits(self: &Arc<Self>, ending: Ending) -> laravel::Result<()> {
        let room = self.clone();
        task::spawn_blocking(move || {
            // An edit takes the document first, so none can slip in during the close.
            let _document = room.doc.transact_mut();
            room.close(ending);
        })
        .await?;

        Ok(())
    }

    fn close(&self, ending: Ending) {
        self.state().is_closed = true;
        self.send(Outgoing::End(ending));
        self.changed.notify_one();
    }

    async fn keep_saved(self: Arc<Self>, rooms: Rooms) {
        loop {
            self.changed.notified().await;
            let deadline = Instant::now() + SAVE_AT_LEAST_EVERY;
            loop {
                tokio::select! {
                    () = self.changed.notified() => {}
                    () = sleep(SAVE_AFTER_QUIET) => break,
                    () = sleep_until(deadline) => break,
                }
            }
            // A failed save is logged and wakes this loop again.
            let _ = self.save().await;
            if rooms.retire(&self) {
                return;
            }
        }
    }
}

impl Rooms {
    /// `None` when the page cannot be edited: it is not in the workspace, is in the trash or cannot be converted.
    pub async fn join(&self, workspace_id: Uuid, page_id: Uuid) -> laravel::Result<Option<Seat>> {
        let socket_id = self.0.last_socket_id.fetch_add(1, Ordering::Relaxed) + 1;

        loop {
            // The page came back from the trash before its text was saved.
            let closed = lock(&self.0.rooms).get(&page_id).cloned();
            if let Some(closed) = closed.filter(|room| room.workspace_id == workspace_id && room.state().is_closed) {
                closed.save().await?;
            }
            let Some(stored) = open_page_document(workspace_id, page_id).await? else {
                return Ok(None);
            };
            let open = lock(&self.0.rooms).get(&page_id).cloned();
            let room = match open.filter(|room| room.document_id == stored.id && !room.state().is_closed) {
                Some(room) => room,
                None => Arc::new(Room::new(workspace_id, page_id, stored).await?),
            };

            let (room, frames) = {
                let mut rooms = lock(&self.0.rooms);
                let room = match rooms.get(&page_id) {
                    // Another socket opened the same document meanwhile.
                    Some(open) if open.document_id == room.document_id && !open.state().is_closed => open.clone(),
                    // It was retired meanwhile, so its save loop has stopped.
                    _ if room.state().is_closed => continue,
                    // It closed meanwhile, and its text is in no other place yet.
                    Some(open) if open.is_closed_unsaved() => continue,
                    other => {
                        if let Some(replaced) = other {
                            replaced.close(Ending::Replaced);
                        }
                        rooms.insert(page_id, room.clone());
                        task::spawn(room.clone().keep_saved(self.clone()));
                        room
                    }
                };
                room.state().sockets += 1;
                let frames = room.outbox.subscribe();
                (room, frames)
            };
            let seat = Seat {
                room,
                socket_id,
                frames,
            };

            // Catches up with a write or a trash whose notice came before the room was registered.
            if let Err(error) = self.changed(page_id, None).await {
                self.leave(seat).await;
                return Err(error);
            }

            return Ok(Some(seat));
        }
    }

    pub async fn leave(&self, seat: Seat) {
        let Seat { room, socket_id, .. } = seat;
        room.remove_cursor(socket_id);
        let is_last = {
            let mut state = room.state();
            state.sockets -= 1;
            state.sockets == 0 && !state.is_closed
        };
        if is_last {
            // A failed save is logged, and the room's own loop tries again.
            let _ = room.save().await;
        }
        self.retire(&room);
    }

    fn retire(&self, room: &Arc<Room>) -> bool {
        let mut rooms = lock(&self.0.rooms);
        {
            let state = room.state();
            if state.is_dirty() || (state.sockets > 0 && !state.is_closed) {
                return false;
            }
        }
        if rooms.get(&room.page_id).is_some_and(|open| Arc::ptr_eq(open, room)) {
            rooms.remove(&room.page_id);
        }
        room.state().is_closed = true;
        room.changed.notify_one();

        true
    }

    pub async fn changed(&self, page_id: Uuid, revision: Option<i64>) -> laravel::Result<()> {
        let Some(room) = lock(&self.0.rooms).get(&page_id).cloned() else {
            return Ok(());
        };
        if revision.is_some_and(|revision| revision <= room.revision()) {
            return Ok(());
        }

        match stored_page_document(room.workspace_id, page_id).await? {
            Some((stored, is_trashed)) if stored.id == room.document_id => {
                if stored.revision != room.revision() {
                    room.merge(stored.state, stored.revision).await?;
                }
                if is_trashed {
                    room.close_to_edits(Ending::Trashed).await?;
                    room.save().await?;
                }
            }
            _ => room.close(Ending::Replaced),
        }

        Ok(())
    }

    pub fn show_agent_edit(&self, page_id: Uuid, edit: AgentEdit) {
        let open = lock(&self.0.rooms).get(&page_id).cloned();
        if let Some(room) = open {
            room.show_agent_edit(edit);
        }
    }

    pub async fn save_open(&self, workspace_id: Uuid, page_id: Uuid) -> laravel::Result<()> {
        let open = lock(&self.0.rooms).get(&page_id).cloned();
        if let Some(room) = open.filter(|room| room.workspace_id == workspace_id) {
            room.save().await?;
        }

        Ok(())
    }

    fn open_rooms(&self) -> Vec<Arc<Room>> {
        lock(&self.0.rooms).values().cloned().collect()
    }

    pub async fn refresh_all(&self) {
        for room in self.open_rooms() {
            if let Err(error) = self.changed(room.page_id, None).await {
                tracing::error!(page_id = %room.page_id, error = %format_args!("{error:#}"), "page document refresh failed");
            }
        }
    }

    /// Errors when text could not be saved. A tab that is still open holds its text and sends it again.
    pub async fn close_all(&self) -> laravel::Result<()> {
        let mut unsaved = self.open_rooms();
        for room in &unsaved {
            room.close_to_edits(Ending::Restarting).await?;
        }

        for attempt in 1..=LAST_SAVE_ATTEMPTS {
            let mut failed = Vec::new();
            for room in unsaved {
                if room.save().await.is_ok() {
                    self.retire(&room);
                } else {
                    failed.push(room);
                }
            }
            if failed.is_empty() {
                return Ok(());
            }
            unsaved = failed;
            if attempt < LAST_SAVE_ATTEMPTS {
                sleep(LAST_SAVE_RETRY_AFTER).await;
            }
        }

        Err(laravel::Error::msg(format!(
            "{} open page documents were not saved",
            unsaved.len()
        )))
    }
}
