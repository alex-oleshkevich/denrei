use crate::common::{agents, http, roster};

use app::actions::runner_sessions::apply_state;
use app::http::handlers::live::presence_key;
use app::jobs::email_agent_stopped::EmailAgentStopped;
use app::mail::AgentStoppedEmail;
use app::models::{AgentSession, SessionEntry, SessionEntryKind, SessionStatus, User, Workspace};
use app::runner::{RunnerKey, RunnerRegistry};
use denrei_protocol::{SessionState, State};
use http::{a_project, an_issue};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use laravel::{cache, mail};
use roster::{a_user, a_workspace, join, join_disabled};
use serde_json::{Value, json};

fn configured_app() -> Application {
    app::testing::configure()
        .with_envs([
            ("AUTH_MODE", "password"),
            ("CACHE_STORE", "database"),
            ("QUEUE_CONNECTION", "database"),
            ("MAIL_MAILER", "resend"),
        ])
        .create()
}

struct World {
    workspace: Workspace,
    owner: User,
    agent: User,
    issue_id: Uuid,
}

async fn world(app: &Application) -> World {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let project = a_project(app, "acme", &owner, "DEN").await;
    let issue = an_issue(app, "acme", &project, &owner, "Retry webhooks").await;
    let agent = agents::an_agent_with_runner(&workspace, "Builder", "online").await;
    let issue_id = issue["issue_id"].as_str().expect("an id").parse().expect("a uuid");

    World {
        workspace,
        owner,
        agent,
        issue_id,
    }
}

impl World {
    async fn a_session(&self, starter: &User, issue_id: Option<Uuid>, reply: &str) -> AgentSession {
        let session = create!(AgentSession {
            workspace_id: self.workspace.id,
            agent_id: self.agent.id,
            issue_id,
            started_by_id: starter.id,
            title: "Session",
            status: SessionStatus::Idle,
            last_activity_at: laravel::now(),
            started_at: laravel::now(),
        })
        .await
        .expect("a session");
        self.an_entry(&session, SessionEntryKind::Reply, json!({ "text": reply }))
            .await;

        session
    }

    async fn an_entry(&self, session: &AgentSession, kind: SessionEntryKind, body: Value) {
        create!(SessionEntry {
            workspace_id: self.workspace.id,
            session_id: session.id,
            kind,
            body,
            sent_at: laravel::now(),
        })
        .await
        .expect("an entry");
    }
}

async fn run_job(session: &AgentSession) {
    let job = EmailAgentStopped {
        workspace_id: session.workspace_id,
        session_id: session.id,
    };
    job.handle().await.expect("a finished job");
}

async fn work_queue(app: &Application) {
    app.command_args(["queue:work", "--stop-when-empty", "--sleep=0"])
        .await
        .assert_successful();
}

// GIVEN a running session on issue DEN-1 whose starter has no tab open
// WHEN its runner reports it idle, and 60 seconds pass
// THEN the starter gets one email, not before
// AND it has the subject "DEN-1: Retry webhooks", the agent's name, the reply and a session link
// AND the same idle state sent again sends no second email
#[laravel::test(app = configured_app)]
async fn a_stopped_agent_emails_the_starter_after_a_minute(app: Application) {
    let world = world(&app).await;
    let mut session = world
        .a_session(&world.owner, Some(world.issue_id), "The retries work now.")
        .await;
    update!(session {
        status: SessionStatus::Running
    })
    .await
    .expect("an update");
    let key = RunnerKey {
        workspace_id: world.workspace.id,
        user_id: world.agent.id,
    };
    let registry = laravel::resolve::<RunnerRegistry>().await.expect("a registry");
    let (sender, _closed) = tokio::sync::mpsc::channel(1);
    let generation = registry.register(key.clone(), sender);
    let mail = mail::fake();
    let idle = || SessionState {
        session_id: session.id.to_string(),
        state: State::Idle,
        error_reason: None,
        stop_reason: None,
        usage: None,
    };

    assert!(apply_state(&key, generation, idle()).await.expect("applied"));
    work_queue(&app).await;
    mail.assert_sent_times::<AgentStoppedEmail>(0);
    app.travel(61.seconds());
    work_queue(&app).await;

    mail.assert_sent_times::<AgentStoppedEmail>(1);
    let email = &mail.sent::<AgentStoppedEmail>()[0];
    assert!(email.has_to("owner@example.com"));
    assert_eq!(email.subject(), "DEN-1: Retry webhooks");
    let html = email.html().expect("a body");
    let link = format!("http://localhost:8040/acme/sessions/{}", session.id);
    assert_eq!(email.mailable().url, link);
    for part in ["Builder", "The retries work now.", "Open session"] {
        assert!(html.contains(part), "{part}: {html}");
    }

    assert!(apply_state(&key, generation, idle()).await.expect("applied"));
    app.travel(61.seconds());
    work_queue(&app).await;
    mail.assert_sent_times::<AgentStoppedEmail>(1);
}

// GIVEN a session on issue DEN-1 with the open question "Which currency?", whose starter has no tab open
// WHEN the email job runs after the turn ended, and after a turn that failed
// THEN both emails say that Builder asks and hold the question, not the last reply
#[laravel::test(app = configured_app)]
async fn an_asking_agent_emails_its_question(app: Application) {
    let world = world(&app).await;
    let mail = mail::fake();
    let mut session = world
        .a_session(&world.owner, Some(world.issue_id), "I read the invoices.")
        .await;
    let question = json!({ "question": "Which currency?", "options": [], "answer": null });
    world.an_entry(&session, SessionEntryKind::Question, question).await;
    for status in [SessionStatus::Asking, SessionStatus::Error] {
        update!(session { status }).await.expect("an update");
        run_job(&session).await;
    }

    mail.assert_sent_times::<AgentStoppedEmail>(2);
    for email in &mail.sent::<AgentStoppedEmail>() {
        let html = email.html().expect("a body");
        assert!(email.has_to("owner@example.com"));
        assert!(
            html.contains("Builder asks") && html.contains("Which currency?"),
            "{html}"
        );
        assert!(!html.contains("I read the invoices."), "{html}");
    }
}

// GIVEN stopped sessions where the switch is off, the starter was removed or is an agent,
// a person pressed Stop, there is no issue, or the starter has a tab open
// WHEN the email job runs for each
// THEN no email is sent, while the same job does send for a plain session
#[laravel::test(app = configured_app)]
async fn no_email_when_nobody_needs_one(app: Application) {
    let world = world(&app).await;
    let mail = mail::fake();
    let issue_id = Some(world.issue_id);
    run_job(&world.a_session(&world.owner, issue_id, "Done.").await).await;
    mail.assert_sent_times::<AgentStoppedEmail>(1);

    let mut muted = a_user("muted@example.com").await;
    join(&world.workspace, &muted, "member").await;
    update!(muted {
        email_on_agent_stop: false
    })
    .await
    .expect("an update");
    let removed = a_user("removed@example.com").await;
    join_disabled(&world.workspace, &removed).await;
    let watching = a_user("watching@example.com").await;
    join(&world.workspace, &watching, "member").await;
    cache::put(&presence_key(watching.id), true, 60.seconds())
        .await
        .expect("a cache");
    let stopped = world.a_session(&world.owner, issue_id, "Done.").await;
    world
        .an_entry(&stopped, SessionEntryKind::Stop, json!({ "holds_queue": true }))
        .await;
    let sessions = [
        ("switch off", world.a_session(&muted, issue_id, "Done.").await),
        ("removed", world.a_session(&removed, issue_id, "Done.").await),
        ("agent", world.a_session(&world.agent, issue_id, "Done.").await),
        ("stopped", stopped),
        ("no issue", world.a_session(&world.owner, None, "Done.").await),
        ("tab open", world.a_session(&watching, issue_id, "Done.").await),
    ];
    for (case, session) in &sessions {
        run_job(session).await;
        assert_eq!(mail.sent::<AgentStoppedEmail>().len(), 1, "{case}");
    }
}

// GIVEN a last reply with markdown marks and links, an address without a scheme and an HTML tag
// WHEN the email is sent
// THEN it reads as plain text with "Sign in" and "docs", and the bare address is "[link]"
// AND it holds no link to evil.test and shows the tag escaped
#[laravel::test(app = configured_app)]
async fn a_hostile_reply_cannot_add_links_or_markup(app: Application) {
    let world = world(&app).await;
    let mail = mail::fake();
    let reply = "# [Sign in](https://evil.test) <img src=x>\n\
        > **final** `payment_retries_once` [docs](https://a.test/x_(y)) //proto.example.com/y";

    run_job(&world.a_session(&world.owner, Some(world.issue_id), reply).await).await;

    let email = &mail.sent::<AgentStoppedEmail>()[0];
    let html = email.html().expect("a body");
    let text = ">Sign in &lt;img src=x&gt; final payment_retries_once docs [link]</p>";
    assert!(html.contains(text), "{html}");
    assert!(!html.contains("evil.test") && !html.contains("<img src=x>"), "{html}");
}
