use std::time::Duration;

use app::sync::{Action, Change, record_change, trash_action};
use laravel::db::{self, Connection};
use laravel::str::uuid;
use laravel::testing::prelude::*;
use serde_json::Value;
use tokio::sync::{mpsc, oneshot};
use tokio_postgres::{AsyncMessage, Client, NoTls};

mod common;

use common::{a_committed_workspace, committing};

const WAIT: Duration = Duration::from_secs(10);
const POLL: Duration = Duration::from_millis(10);
const MAX_POLLS: u32 = 1000;
const LARGE_CHANGE_COUNT: usize = 500;
const NOTIFY_PAYLOAD_LIMIT: usize = 8000;

async fn listening(url: &str) -> (Client, mpsc::UnboundedReceiver<String>) {
    let (client, mut connection) = tokio_postgres::connect(url, NoTls).await.expect("a listener");
    let (payloads, listener) = mpsc::unbounded_channel();
    laravel::task::spawn(async move {
        while let Some(Ok(message)) = std::future::poll_fn(|cx| connection.poll_message(cx)).await {
            if let AsyncMessage::Notification(notification) = message {
                let _ = payloads.send(notification.payload().to_owned());
            }
        }
    });
    client.batch_execute("LISTEN sync").await.expect("listening");

    (client, listener)
}

async fn next_raw_payload(listener: &mut mpsc::UnboundedReceiver<String>) -> String {
    tokio::time::timeout(WAIT, listener.recv())
        .await
        .expect("a notification in time")
        .expect("a notification")
}

async fn next_payload(listener: &mut mpsc::UnboundedReceiver<String>) -> Value {
    serde_json::from_str(&next_raw_payload(listener).await).expect("a JSON payload")
}

fn a_change() -> Change {
    Change {
        model: "issues",
        id: uuid(),
        action: Action::Insert,
    }
}

async fn wait_for_blocked_writer(connection: &Connection) {
    for _ in 0..MAX_POLLS {
        let blocked = db::query!(
            connection,
            "SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database() AND query LIKE 'UPDATE workspaces SET last_sync_id%'"
        )
        .scalar::<i64>()
        .await
        .expect("a count")
        .unwrap_or(0);

        if blocked > 0 {
            return;
        }

        tokio::time::sleep(POLL).await;
    }

    panic!("the second transaction never blocked on the workspace row");
}

// GIVEN two transactions in one workspace that both call record_change concurrently
// WHEN both commit
// THEN they get ids N and N+1 and their notifications arrive in that order
#[laravel::test]
async fn concurrent_transactions_get_gapless_ids_in_commit_order(_app: Application) {
    let (connection, url) = committing().await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let workspace_id = workspace.id;
    let (_client, mut listener) = listening(&url).await;
    let (first_recorded, first_recorded_signal) = oneshot::channel();
    let (commit_first, commit_first_signal) = oneshot::channel();

    let first = connection.transaction(async |tx| {
        let sync_id = record_change(tx, workspace_id, &[a_change()]).await?;
        first_recorded.send(()).expect("the test is waiting");
        commit_first_signal
            .await
            .expect("the test releases the first transaction");

        Ok(sync_id)
    });
    let second = async {
        first_recorded_signal.await.expect("the first transaction recorded");
        connection
            .transaction(async |tx| record_change(tx, workspace_id, &[a_change()]).await)
            .await
    };
    let release = async {
        wait_for_blocked_writer(&connection).await;
        commit_first.send(()).expect("the first transaction is waiting");
    };

    let (first, second, ()) = tokio::join!(first, second, release);
    let (first, second) = (first.expect("the first commit"), second.expect("the second commit"));

    assert_eq!(second, first + 1);
    for expected in [first, second] {
        let payload = next_payload(&mut listener).await;
        assert_eq!(payload["sync_id"], expected);
        assert_eq!(payload["workspace_id"], workspace_id.to_string());
    }
}

// GIVEN a transaction that calls record_change and rolls back
// THEN no notification arrives and the next change gets the same id
#[laravel::test]
async fn a_rolled_back_transaction_sends_nothing_and_keeps_its_id(_app: Application) {
    let (connection, url) = committing().await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let workspace_id = workspace.id;
    let (_client, mut listener) = listening(&url).await;

    let rolled_back = connection
        .transaction(async |tx| {
            record_change(tx, workspace_id, &[a_change()]).await?;

            Err::<(), _>(laravel::Error::msg("rolled back on purpose"))
        })
        .await;
    assert!(rolled_back.is_err());

    let committed = a_change();
    let committed_id = committed.id;
    let sync_id = connection
        .transaction(async |tx| record_change(tx, workspace_id, &[committed]).await)
        .await
        .expect("a commit");

    assert_eq!(sync_id, 1);
    let payload = next_payload(&mut listener).await;
    assert_eq!(payload["sync_id"], 1);
    assert_eq!(payload["changes"][0]["id"], committed_id.to_string());
    assert_eq!(payload["changes"].as_array().map(Vec::len), Some(1));
}

// GIVEN one change list of 500 rows
// WHEN recorded
// THEN every notification payload is under 8000 bytes, all carry the same sync_id, and together they hold all 500 changes
#[laravel::test]
async fn a_large_change_list_arrives_complete_in_small_notifications(_app: Application) {
    let (connection, url) = committing().await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let workspace_id = workspace.id;
    let (_client, mut listener) = listening(&url).await;
    let changes: Vec<Change> = (0..LARGE_CHANGE_COUNT).map(|_| a_change()).collect();

    let sync_id = connection
        .transaction(async |tx| record_change(tx, workspace_id, &changes).await)
        .await
        .expect("a commit");

    let mut received = 0;
    let mut notifications = 0;
    while received < LARGE_CHANGE_COUNT {
        let raw = next_raw_payload(&mut listener).await;
        assert!(raw.len() < NOTIFY_PAYLOAD_LIMIT);
        let payload: Value = serde_json::from_str(&raw).expect("a JSON payload");
        assert_eq!(payload["sync_id"], sync_id);
        received += payload["changes"].as_array().expect("a change list").len();
        notifications += 1;
    }

    assert_eq!(received, LARGE_CHANGE_COUNT);
    assert!(notifications > 1);
}

// GIVEN a workspace id that does not exist
// THEN record_change returns an error, never id 0
#[laravel::test]
async fn a_missing_workspace_is_an_error(_app: Application) {
    let result = db::transaction(async |tx| record_change(tx, uuid(), &[a_change()]).await).await;

    assert!(result.is_err());
}

// GIVEN a trash and a restore of an epic or a label
// WHEN their sync action is chosen
// THEN a trash is a delete and a restore an insert, so open clients drop and re-add the row
#[test]
fn a_trash_is_a_delete_and_a_restore_an_insert() {
    assert_eq!(serde_json::to_value(trash_action(true)).expect("an action"), "D");
    assert_eq!(serde_json::to_value(trash_action(false)).expect("an action"), "I");
}
