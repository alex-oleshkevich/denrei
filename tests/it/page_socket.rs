use crate::common;

use std::net::SocketAddr;
use std::time::Duration;

use app::actions::pages::{
    MAX_BODY_CHARS, MAX_STATE_BYTES, discard_blank_pages, open_page_document, stored_page_document,
};
use app::models::User;
use app::page_rooms::{Rooms, yrs_document};
use common::committing;
use common::http::{an_api_key, fake_default_disk};
use common::mcp::tool;
use common::roster::{a_user, a_workspace, join};
use common::ws::{APP_URL, FIN_BINARY_FRAME, Socket, closed_with, next_frame, send_frame, serving, upgrade};
use laravel::db;
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use serde_json::{Value, json};
use tokio::sync::broadcast::error::TryRecvError;
use tokio_tungstenite::tungstenite::{Error, Message as Frame};
use yrs::sync::{Message, SyncMessage};
use yrs::updates::decoder::Decode;
use yrs::updates::encoder::Encode;
use yrs::{
    Doc, GetString, ReadTxn, StateVector, Text, Transact, Update, XmlElementPrelim, XmlFragment, XmlFragmentRef,
    XmlOut, XmlTextPrelim, XmlTextRef,
};

const WAIT: Duration = Duration::from_secs(20);
const POLL_EVERY: Duration = Duration::from_millis(50);
const FORBIDDEN: u16 = 4403;
/// A browser: a socket and its own copy of the document.
struct Browser {
    socket: Socket,
    doc: Doc,
}

fn app_in_none_mode() -> Application {
    app::testing::configure()
        .with_envs([("AUTH_MODE", "none"), ("APP_URL", APP_URL)])
        .create()
}

async fn a_page(app: &Application, owner: &User) -> Uuid {
    let page: Value = app
        .post("/api/workspaces/acme/pages")
        .json(json!({ "title": "Notes", "body": "one\n\ntwo" }))
        .acting_as(owner)
        .await
        .assert_created()
        .json();

    page["page_id"].as_str().expect("an id").parse().expect("a uuid")
}

fn page_path(page_id: Uuid) -> String {
    format!("/api/workspaces/acme/pages/{page_id}/ws")
}

#[laravel::test(app = app_in_none_mode)]
async fn cleanup_keeps_a_blank_pages_oversized_first_paste(app: Application) {
    let owner = a_user("owner@localhost").await;
    let workspace = a_workspace(&owner, "acme").await;
    let page: Value = app
        .post("/api/workspaces/acme/pages")
        .json(json!({}))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let page_id: Uuid = page["page_id"].as_str().expect("an id").parse().expect("a uuid");
    let rooms = laravel::resolve::<Rooms>().await.expect("rooms");
    let seat = rooms
        .join(workspace.id, page_id)
        .await
        .expect("a join")
        .expect("a room");
    let doc = Doc::new();
    let fragment = doc.get_or_insert_xml_fragment("default");
    let bytes = {
        let mut txn = doc.transact_mut();
        let paragraph = fragment.push_back(&mut txn, XmlElementPrelim::empty("paragraph"));
        paragraph.push_back(&mut txn, XmlTextPrelim::new("x".repeat(MAX_BODY_CHARS + 1)));
        Message::Sync(SyncMessage::Update(txn.encode_update_v1())).encode_v1()
    };
    assert!(seat.room.receive(seat.socket_id, owner.id, &bytes).is_some());
    rooms.leave(seat).await;
    db::query!("UPDATE pages SET created_at = now() - interval '2 hours' WHERE id = {page_id}")
        .statement()
        .await
        .expect("an old page");
    discard_blank_pages().await.expect("a cleanup");

    let stored = open_page_document(workspace.id, page_id)
        .await
        .expect("a lookup")
        .expect("a retained document");
    assert!(stored.state.len() > MAX_BODY_CHARS);
}

#[laravel::test(app = app_in_none_mode)]
async fn document_refresh_requires_the_pages_workspace(app: Application) {
    let owner = a_user("owner@localhost").await;
    let workspace = a_workspace(&owner, "acme").await;
    let other = a_workspace(&owner, "other").await;
    let page_id = a_page(&app, &owner).await;
    let document = open_page_document(workspace.id, page_id)
        .await
        .expect("a lookup")
        .expect("a document");

    let own = stored_page_document(workspace.id, page_id).await.expect("a lookup");
    let foreign = stored_page_document(other.id, page_id).await.expect("a lookup");

    assert_eq!(own.map(|(stored, _)| stored.id), Some(document.id));
    assert!(foreign.is_none());
}

#[laravel::test(app = app_in_none_mode)]
async fn rejecting_an_oversized_merge_keeps_the_local_edit(app: Application) {
    let disk = fake_default_disk();
    let owner = a_user("owner@localhost").await;
    let workspace_id = a_workspace(&owner, "acme").await.id;
    let page_id = a_page(&app, &owner).await;
    let rooms = laravel::resolve::<Rooms>().await.expect("rooms");
    let mut seat = rooms
        .join(workspace_id, page_id)
        .await
        .expect("a join")
        .expect("a room");
    let (base, _) = seat.room.encode().await.expect("the shared base");
    let (local, local_fragment) = yrs_document(&base).expect("a local document");
    let (remote, remote_fragment) = yrs_document(&base).expect("a remote document");
    let text_len = MAX_STATE_BYTES / 2;
    let remote_state = {
        let mut txn = remote.transact_mut();
        text_at(&remote_fragment, &txn, 1).push(&mut txn, &"r".repeat(text_len));
        txn.encode_state_as_update_v1(&StateVector::default())
    };
    assert!(remote_state.len() <= MAX_STATE_BYTES);
    db::query!(
        "UPDATE page_documents SET state = {remote_state}, revision = revision + 1
         WHERE workspace_id = {workspace_id} AND page_id = {page_id}"
    )
    .statement()
    .await
    .expect("another process saved its edit");

    let local_update = {
        let mut txn = local.transact_mut();
        text_at(&local_fragment, &txn, 0).push(&mut txn, &"l".repeat(text_len));
        Message::Sync(SyncMessage::Update(txn.encode_update_v1())).encode_v1()
    };
    assert!(seat.room.receive(seat.socket_id, owner.id, &local_update).is_some());
    seat.frames.try_recv().expect("the accepted local edit");
    let saved = seat.room.save().await;

    assert!(
        matches!(seat.frames.try_recv(), Err(TryRecvError::Empty)),
        "the oversized merge was broadcast"
    );
    assert!(saved.is_err(), "the save reported success");
    let (retained, _) = seat.room.encode().await.expect("the retained document");
    let local_state = local.transact().encode_state_as_update_v1(&StateVector::default());
    assert!(
        retained == local_state,
        "the local edit changed during the rejected merge"
    );
    assert!(seat.room.save().await.is_err(), "the unsaved edit must stay dirty");
    assert!(
        rooms.join(workspace_id, page_id).await.is_err(),
        "a new editor joined a stale room"
    );

    let document_id = seat.room.document_id;
    rooms.leave(seat).await;
    rooms.close_all().await;

    let recovery_path = format!("page-recovery/{workspace_id}/{page_id}/{document_id}.yrs");
    let preserved = disk.get(&recovery_path).await.expect("a preserved recovery snapshot");
    assert_eq!(preserved.as_ref(), local_state.as_slice());
    assert!(
        rooms.join(workspace_id, page_id).await.is_err(),
        "shutdown retired the dirty room"
    );
}

// The fragment is taken before the transaction: asking the document for it inside one never returns.
fn text_at(fragment: &XmlFragmentRef, txn: &impl ReadTxn, index: u32) -> XmlTextRef {
    let Some(XmlOut::Element(paragraph)) = fragment.get(txn, index) else {
        panic!("no paragraph");
    };
    let Some(XmlOut::Text(text)) = paragraph.get(txn, 0) else {
        panic!("no text");
    };

    text
}

impl Browser {
    /// Connects and syncs both ways, keeping what `doc` already holds.
    async fn open(address: SocketAddr, page_id: Uuid, doc: Doc) -> Self {
        let socket = upgrade(address, &page_path(page_id), ("origin", APP_URL))
            .await
            .expect("an upgraded socket");
        doc.get_or_insert_xml_fragment("default");
        let mut browser = Self { socket, doc };
        let state_vector = browser.doc.transact().state_vector();
        browser.send(SyncMessage::SyncStep1(state_vector)).await;
        let mut synced = 0;
        while synced < 2 {
            synced += usize::from(browser.receive().await);
        }

        browser
    }

    async fn send(&mut self, message: SyncMessage) {
        send_frame(&mut self.socket, FIN_BINARY_FRAME, &Message::Sync(message).encode_v1()).await;
    }

    async fn receive(&mut self) -> bool {
        let Frame::Binary(bytes) = next_frame(&mut self.socket).await.expect("an open socket") else {
            return false;
        };
        match Message::decode_v1(&bytes).expect("a y-protocols message") {
            Message::Sync(SyncMessage::SyncStep1(state_vector)) => {
                let update = self.doc.transact().encode_state_as_update_v1(&state_vector);
                self.send(SyncMessage::SyncStep2(update)).await;
                true
            }
            Message::Sync(SyncMessage::SyncStep2(update)) => {
                self.apply(&update);
                true
            }
            Message::Sync(SyncMessage::Update(update)) => {
                self.apply(&update);
                false
            }
            _ => false,
        }
    }

    fn apply(&self, update: &[u8]) {
        let update = Update::decode_v1(update).expect("an update");
        self.doc.transact_mut().apply_update(update).expect("an applied update");
    }

    fn paragraph(&self, index: u32) -> String {
        let fragment = self.doc.get_or_insert_xml_fragment("default");
        let txn = self.doc.transact();

        text_at(&fragment, &txn, index).get_string(&txn)
    }

    async fn type_in(&mut self, index: u32, typed: &str) {
        let fragment = self.doc.get_or_insert_xml_fragment("default");
        let update = {
            let mut txn = self.doc.transact_mut();
            text_at(&fragment, &txn, index).push(&mut txn, typed);
            txn.encode_update_v1()
        };
        self.send(SyncMessage::Update(update)).await;
    }

    /// Returns once the server has taken in everything sent before.
    async fn settle(&mut self) {
        let state_vector = self.doc.transact().state_vector();
        self.send(SyncMessage::SyncStep1(state_vector)).await;
        while !self.receive().await {}
    }

    async fn sees(&mut self, index: u32, text: &str) {
        while self.paragraph(index) != text {
            self.receive().await;
        }
    }
}

async fn body_becomes(page_id: Uuid, body: &str) {
    let mut saved = String::new();
    let waited = tokio::time::timeout(WAIT, async {
        while saved != body {
            tokio::time::sleep(POLL_EVERY).await;
            saved = db::query!("SELECT body FROM pages WHERE id = {page_id}")
                .scalar::<String>()
                .await
                .expect("a body")
                .expect("a page");
        }
    })
    .await;
    assert!(waited.is_ok(), "the body stayed {saved:?}");
}

// Two people's edits are merged and saved as markdown.
// GIVEN two sockets on a page with the paragraphs "one" and "two"
// WHEN one types in "one" and the other in "two"
// THEN each sees the other's text
// AND the page is saved as "one a\n\ntwo b"
#[laravel::test(app = app_in_none_mode)]
async fn two_sockets_merge_their_edits_into_the_body(app: Application) {
    let owner = a_user("owner@localhost").await;
    a_workspace(&owner, "acme").await;
    let page_id = a_page(&app, &owner).await;
    let address = serving(app).await;
    let mut first = Browser::open(address, page_id, Doc::new()).await;
    let mut second = Browser::open(address, page_id, Doc::new()).await;

    first.type_in(0, " a").await;
    second.type_in(1, " b").await;

    first.sees(1, "two b").await;
    second.sees(0, "one a").await;
    body_becomes(page_id, "one a\n\ntwo b").await;
}

// A restart loses no text and doubles none.
// GIVEN two connected browsers, with text typed just before the server closes its rooms
// WHEN both type while disconnected and connect again
// THEN each text is in the page exactly once
#[laravel::test(app = app_in_none_mode)]
async fn a_restart_neither_loses_nor_doubles_text(app: Application) {
    let owner = a_user("owner@localhost").await;
    a_workspace(&owner, "acme").await;
    let page_id = a_page(&app, &owner).await;
    let address = serving(app).await;
    let mut first = Browser::open(address, page_id, Doc::new()).await;
    let mut second = Browser::open(address, page_id, Doc::new()).await;
    first.type_in(0, " before").await;
    second.sees(0, "one before").await;

    laravel::resolve::<Rooms>().await.expect("the rooms").close_all().await;
    body_becomes(page_id, "one before\n\ntwo").await;
    // The sockets are closed, so these stay in the browsers until they reconnect.
    first.type_in(0, " first").await;
    second.type_in(1, " second").await;

    let mut first = Browser::open(address, page_id, first.doc).await;
    let mut second = Browser::open(address, page_id, second.doc).await;

    first.sees(1, "two second").await;
    second.sees(0, "one before first").await;
    body_becomes(page_id, "one before first\n\ntwo second").await;
}

// An agent writes while a person types, and both changes stay.
// GIVEN a browser whose typing is not saved yet
// WHEN an agent sends edits, also to the typed text, and later a body with its version
// THEN the page holds the person's and the agent's text
#[laravel::test(app = app_in_none_mode)]
async fn an_agent_write_during_typing_keeps_both(app: Application) {
    let owner = a_user("owner@localhost").await;
    a_workspace(&owner, "acme").await;
    let page_id = a_page(&app, &owner).await;
    let token = an_api_key(&app, &owner, "write").await;
    let address = serving(app.clone()).await;
    let mut person = Browser::open(address, page_id, Doc::new()).await;

    person.type_in(0, " typed").await;
    person.settle().await;
    let edits = json!([{ "old_text": "two", "new_text": "two agent" }, { "old_text": "typed", "new_text": "written" }]);
    let edited = tool(&app, &token, "page_update", json!({ "page": page_id, "edits": edits })).await;
    assert_eq!(edited["structuredContent"]["body"], "one written\n\ntwo agent");
    body_becomes(page_id, "one written\n\ntwo agent").await;
    // The test's writes are never committed, so no notice of this one reaches the room by itself.
    let rooms = laravel::resolve::<Rooms>().await.expect("the rooms");
    rooms.changed(page_id, None).await.expect("a merged room");
    person.sees(1, "two agent").await;

    let version =
        tool(&app, &token, "page_get", json!({ "page": page_id })).await["structuredContent"]["page"]["version"]
            .clone();
    person.type_in(0, " more").await;
    let write = json!({ "page": page_id, "base_version": version, "body": "one written\n\ntwo rewritten" });
    tool(&app, &token, "page_update", write).await;
    body_becomes(page_id, "one written more\n\ntwo rewritten").await;
}

// An API key or another site cannot open the page socket; a key would let a read-only key write.
// GIVEN a write key of the workspace's owner, and a member of the workspace
// WHEN the key asks for the page socket, or the request comes from another origin
// THEN the reply is 403
#[laravel::test(app = app_in_none_mode)]
async fn an_api_key_or_a_foreign_origin_cannot_open_the_page_socket(app: Application) {
    let owner = a_user("owner@localhost").await;
    a_workspace(&owner, "acme").await;
    let page_id = a_page(&app, &owner).await;
    let token = an_api_key(&app, &owner, "write").await;
    let address = serving(app).await;
    let bearer = format!("Bearer {token}");

    for header in [("authorization", bearer.as_str()), ("origin", "https://evil.example")] {
        let refused = upgrade(address, &page_path(page_id), header).await;

        assert!(matches!(refused, Err(Error::Http(response)) if response.status() == 403));
    }
}

// A person outside the workspace gets nothing of its page.
// GIVEN a page in a workspace the signed-in person is no member of
// WHEN they open its socket
// THEN it closes with 4403 before any document frame
#[laravel::test(app = app_in_none_mode)]
async fn a_non_member_cannot_open_the_page_socket(app: Application) {
    let _visitor = a_user("owner@localhost").await;
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let address = serving(app).await;

    let mut socket = upgrade(address, &page_path(laravel::str::uuid()), ("origin", APP_URL))
        .await
        .expect("an upgraded socket");

    assert_eq!(closed_with(&mut socket).await.map(|(code, _)| code), Some(FORBIDDEN));
}

// Disabling a member closes their page socket.
// GIVEN a member with an open page socket
// WHEN an owner disables them
// THEN the socket closes with 4403
#[laravel::test(app = app_in_none_mode)]
async fn disabling_a_member_closes_their_page_socket(app: Application) {
    let member = a_user("owner@localhost").await;
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    join(&workspace, &member, "member").await;
    let page_id = a_page(&app, &owner).await;
    let address = serving(app.clone()).await;
    let mut browser = Browser::open(address, page_id, Doc::new()).await;

    app.patch(format!("/api/workspaces/acme/members/{}", member.id))
        .json(json!({ "status": "disabled" }))
        .acting_as(&owner)
        .await
        .assert_ok();
    // The test's writes are never committed, so their notification is sent from a connection that commits.
    let (connection, _) = committing().await;
    let payload = json!({
        "workspace_id": workspace.id,
        "sync_id": 1,
        "changes": [{ "model": "workspace_members", "id": member.id, "action": "U" }],
    })
    .to_string();
    db::query!(connection, "SELECT pg_notify('sync', {payload})")
        .statement()
        .await
        .expect("a notification");

    assert_eq!(
        closed_with(&mut browser.socket).await.map(|(code, _)| code),
        Some(FORBIDDEN)
    );
}
