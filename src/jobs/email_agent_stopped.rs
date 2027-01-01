use laravel::queue::{Queueable, job};
use laravel::str::Uuid;
use laravel::{cache, db, mail, url};

use crate::actions::agent_sessions::find_session;
use crate::actions::issues::find_issue;
use crate::actions::projects::find_project;
use crate::actions::session_questions::open_question;
use crate::config::auth::{Auth, AuthMode};
use crate::http::handlers::live::presence_key;
use crate::http::principal::is_active_member;
use crate::mail::{AgentStoppedEmail, last_sentences, plain_text};
use crate::models::{AgentSession, SessionEntry, SessionEntryKind, SessionStatus, User, UserKind, Workspace};

const DEBOUNCE_SECONDS: i64 = 60;
const TITLE_LIMIT: usize = 150;

#[derive(Queueable)]
pub struct EmailAgentStopped {
    pub workspace_id: Uuid,
    pub session_id: Uuid,
}

#[job(debounce_for = DEBOUNCE_SECONDS.seconds(), tries = 3)]
impl EmailAgentStopped {
    fn debounce_id(&self) -> Uuid {
        self.session_id
    }

    #[tracing::instrument(skip_all, fields(workspace_id = %self.workspace_id, session_id = %self.session_id))]
    pub async fn handle(self) -> laravel::Result<()> {
        let config = laravel::config();
        // The log mailer writes whole emails to the log, and without sign-in nobody owns an address.
        if config.mail.default == "log" || config.section::<Auth>().mode == AuthMode::None {
            return Ok(());
        }

        if let Some((starter, email)) = self.email().await? {
            mail::to(&starter).send(email).await?;
        }

        Ok(())
    }
}

impl EmailAgentStopped {
    pub async fn dispatch_for(session: &AgentSession) -> laravel::Result<()> {
        if session.issue_id.is_some() {
            Self {
                workspace_id: session.workspace_id,
                session_id: session.id,
            }
            .dispatch()
            .await?;
        }

        Ok(())
    }

    async fn email(&self) -> laravel::Result<Option<(User, AgentStoppedEmail)>> {
        let Self {
            workspace_id,
            session_id,
        } = *self;
        let Some(session) = find_session(workspace_id, session_id).await? else {
            return Ok(None);
        };
        let is_stopped = matches!(
            session.status,
            SessionStatus::Idle | SessionStatus::Asking | SessionStatus::Error
        );
        let Some(issue_id) = session.issue_id.filter(|_| is_stopped) else {
            return Ok(None);
        };

        // A waiting prompt starts the agent again, unless a hold that no person set (`earlier_only`) keeps it back.
        // Any other held queue means that a person pressed Stop.
        let is_waiting_or_held = db::query!(
            "SELECT EXISTS (SELECT 1 FROM session_entries e WHERE e.workspace_id = {workspace_id} AND e.session_id = {session_id}
             AND ((e.kind = 'stop' AND e.body ->> 'holds_queue' = 'true' AND e.body ->> 'earlier_only' IS DISTINCT FROM 'true')
               OR (e.kind = 'prompt' AND e.sent_at IS NULL
                   AND (e.body -> 'question' IS NOT NULL
                        OR NOT EXISTS (SELECT 1 FROM session_entries h WHERE h.session_id = e.session_id AND h.kind = 'stop'
                                       AND h.body ->> 'holds_queue' = 'true' AND e.id < h.id)))))"
        )
        .scalar::<bool>()
        .await?
        .unwrap_or_default();
        let issue = find_issue(workspace_id, issue_id)
            .await?
            .filter(|issue| issue.deleted_at.is_none());
        let starter = User::find(session.started_by_id)
            .await?
            .filter(|user| user.kind == UserKind::Human && user.email_on_agent_stop);
        let (false, Some(issue), Some(starter)) = (is_waiting_or_held, issue, starter) else {
            return Ok(None);
        };
        if !is_active_member(workspace_id, starter.id).await? || cache::has(&presence_key(starter.id)).await? {
            return Ok(None);
        }

        let Some(project) = find_project(workspace_id, issue.project_id).await? else {
            return Ok(None);
        };
        let workspace = Workspace::find_or_fail(workspace_id).await?;
        // A turn can ask and then fail, and its question stays open.
        let question = open_question(workspace_id, session_id).await?;
        let is_asking = question.is_some();
        let excerpt = if let Some(question) = question {
            question.body["question"].as_str().map(plain_text)
        } else {
            SessionEntry::query()
                .filter(
                    SessionEntry::workspace_id.eq(workspace_id)
                        & SessionEntry::session_id.eq(session_id)
                        & SessionEntry::kind.eq(SessionEntryKind::Reply),
                )
                .order_by(SessionEntry::id.desc())
                .first()
                .await?
                .and_then(|reply| reply.body["text"].as_str().map(last_sentences))
        };
        let title: String = plain_text(&issue.title).chars().take(TITLE_LIMIT).collect();
        let email = AgentStoppedEmail {
            agent_name: User::find_or_fail(session.agent_id).await?.name,
            issue: format!("{}-{}: {title}", project.key, issue.number),
            is_asking,
            is_failed: session.status == SessionStatus::Error,
            excerpt: excerpt.unwrap_or_default(),
            url: url::to(&format!("/{}/sessions/{session_id}", workspace.slug)),
            settings_url: url::to(&format!("/{}/settings/profile", workspace.slug)),
        };

        Ok(Some((starter, email)))
    }
}
