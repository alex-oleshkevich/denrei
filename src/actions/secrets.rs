use std::net::Ipv4Addr;

use laravel::crypt;
use laravel::db;
use laravel::str::{self, Uuid};
use laravel::time::Timestamp;
use laravel::validation::InvalidInput;
use serde::Serialize;

use crate::actions::members::lock_workspace;

mod providers;
use providers::validate_reference;
pub use providers::{ProviderInput, ProviderView, check_provider, delete_provider, providers, save_provider};

use crate::sync::{Action, Change, record_change};

const MAX_PATTERN: usize = 60;
const MAX_VALUE: usize = 16384;
const MAX_RULES: i64 = 500;
const MAX_RESULTS: i64 = 1000;
const MAX_ACCESS_ROWS: i64 = 100;
const MAX_HOST: usize = 253;

fn invalid(field: &str, message: &str) -> laravel::Error {
    InvalidInput::new().with(field, message).into()
}

#[laravel::input]
#[validate(authenticated)]
pub struct SecretInput {
    #[validate(required, max_length(100), regex(r"\A[A-Za-z0-9_]+\z").message("Use letters, numbers and underscores."))]
    name: String,
    #[validate(max_length(500))]
    description: Option<String>,
    #[validate(required, one_of("project", "exact", "pattern", "previews"))]
    scope: String,
    pattern: Option<String>,
    environment_id: Option<Uuid>,
    provider_id: Option<Uuid>,
    #[validate(max_length(16384))]
    source: Option<String>,
    #[validate(required, one_of("direct", "proxy"))]
    mode: String,
    #[validate(max_items(20))]
    hosts: Vec<String>,
    #[validate(max_items(50))]
    agent_ids: Vec<Uuid>,
}

#[derive(db::FromRow, Serialize)]
pub struct SecretView {
    #[serde(rename = "id")]
    secret_id: Uuid,
    name: String,
    description: String,
    scope: String,
    pattern: Option<String>,
    environment_id: Option<Uuid>,
    provider_id: Option<Uuid>,
    mode: String,
    hosts: db::Json<Vec<String>>,
    agent_ids: db::Json<Vec<Uuid>>,
}

pub async fn secrets(workspace_id: Uuid, project_id: Uuid) -> laravel::Result<Vec<SecretView>> {
    db::query!(
        "SELECT id AS secret_id,name,description,scope,environment_id,pattern,provider_id,mode,to_jsonb(hosts) AS hosts,
         to_jsonb(ARRAY(SELECT agent_id FROM secret_agents WHERE secret_id=project_secrets.id ORDER BY agent_id)) AS agent_ids
         FROM project_secrets WHERE workspace_id={workspace_id} AND project_id={project_id}
         ORDER BY name,scope,id LIMIT {MAX_RULES}"
    )
    .select_as::<SecretView>()
    .await
}

#[derive(db::FromRow, Serialize)]
pub struct AccessView {
    #[serde(rename = "id")]
    access_id: Uuid,
    agent_id: Uuid,
    session_id: Uuid,
    secret_id: Option<Uuid>,
    operation: String,
    result: String,
    created_at: Timestamp,
}

pub async fn access(workspace_id: Uuid, project_id: Uuid) -> laravel::Result<Vec<AccessView>> {
    db::query!(
        "SELECT id AS access_id,agent_id,session_id,secret_id,operation,result,created_at FROM secret_access
         WHERE workspace_id={workspace_id} AND project_id={project_id} ORDER BY created_at DESC LIMIT {MAX_ACCESS_ROWS}"
    )
    .select_as::<AccessView>()
    .await
}

pub async fn check(workspace_id: Uuid, project_id: Uuid, id: Uuid) -> laravel::Result<()> {
    let rule = matching_secrets(workspace_id, project_id, Lookup::Check(id))
        .await?
        .pop()
        .ok_or_else(|| laravel::abort(404))?;
    rule.value(workspace_id, false).await?;
    Ok(())
}

fn validate(input: &SecretInput) -> laravel::Result<()> {
    let SecretInput {
        scope,
        pattern,
        environment_id,
        mode,
        hosts,
        ..
    } = input;
    if (scope == "exact") != environment_id.is_some()
        || (scope == "pattern") != pattern.is_some()
        || pattern.as_ref().is_some_and(|s| {
            s.len() > MAX_PATTERN || !s.contains('*') || s.contains('/') || s.chars().any(char::is_control)
        })
    {
        return Err(invalid("scope", "Select an environment or a pattern containing *."));
    }
    if (mode == "proxy") == hosts.is_empty() || hosts.iter().any(|host| !valid_host(host)) {
        return Err(invalid(
            "hosts",
            "Use exact lowercase HTTPS host names for proxy secrets.",
        ));
    }
    Ok(())
}

// An agent names its previews, so an open scope would let it choose what {environment} reads.
fn check_placeholder(reference: &str, scope: &str, pattern: Option<&str>) -> laravel::Result<()> {
    let is_limited = scope == "exact" || pattern.is_some_and(|s| s.chars().any(|c| c != '*'));
    if reference.contains("{environment}") && !is_limited {
        return Err(invalid(
            "scope",
            "Use {environment} with one environment or a name pattern such as preview-*.",
        ));
    }
    Ok(())
}

pub async fn save(
    workspace_id: Uuid,
    project_id: Uuid,
    secret_id: Option<Uuid>,
    input: SecretInput,
) -> laravel::Result<Uuid> {
    validate(&input)?;
    let SecretInput {
        name,
        description,
        scope,
        pattern,
        environment_id,
        provider_id,
        source,
        mode,
        hosts,
        agent_ids,
    } = input;

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;

        let old = match secret_id {
            Some(id) => Some(
                db::query!(
                    "SELECT source,provider_id FROM project_secrets
                     WHERE workspace_id={workspace_id} AND project_id={project_id} AND id={id}"
                )
                .select_one_as::<(String, Option<Uuid>)>()
                .await?
                .ok_or_else(|| laravel::abort(404))?,
            ),
            None => None,
        };
        let id = secret_id.unwrap_or_else(str::uuid);
        let raw = match source {
            Some(raw) if provider_id.is_some() => raw.trim().to_owned(),
            Some(raw) => raw,
            None => {
                let (source, _) = old
                    .filter(|(_, old_provider_id)| *old_provider_id == provider_id)
                    .ok_or_else(|| invalid("source", "Supply a secret or reference."))?;
                crypt::decrypt(&source)?
            }
        };
        if let Some(provider_id) = provider_id {
            check_placeholder(&raw, &scope, pattern.as_deref())?;
            let kind = db::query!(
                "SELECT kind FROM secret_providers WHERE id={provider_id} AND workspace_id={workspace_id}"
            )
            .scalar::<String>()
            .await?
            .ok_or_else(|| laravel::abort(422))?;
            validate_reference(&kind, &raw)?;
        }
        let source = crypt::encrypt(raw)?;

        let agents = db::Json(&agent_ids);
        let count = i64::try_from(agent_ids.len()).map_err(|_| laravel::abort(422))?;
        let valid = db::query!(
            "SELECT
            ({environment_id}::uuid IS NULL OR EXISTS (SELECT 1 FROM environments WHERE id={environment_id} AND workspace_id={workspace_id} AND project_id={project_id}))
            AND (SELECT count(*) FROM workspace_members m JOIN users u ON u.id=m.user_id
                 WHERE m.workspace_id={workspace_id} AND m.removed_at IS NULL AND u.kind='agent'
                 AND u.id IN (SELECT value::uuid FROM jsonb_array_elements_text({agents}::jsonb))) = {count}
            AND (SELECT count(*) FROM project_secrets WHERE project_id={project_id} AND id <> {id}) < {MAX_RULES}
            AND NOT EXISTS (SELECT 1 FROM project_secrets WHERE project_id={project_id} AND id <> {id}
                AND name={name} AND scope={scope} AND pattern IS NOT DISTINCT FROM {pattern}
                AND environment_id IS NOT DISTINCT FROM {environment_id})"
        )
        .scalar::<bool>()
        .await?;
        if valid != Some(true) {
            return Err(invalid("scope", "Check the project, agents, secret limit and duplicate names."));
        }

        let hosts = db::Json(hosts);
        let description = description.unwrap_or_default();
        db::query!(
            tx,
            "INSERT INTO project_secrets (id,workspace_id,project_id,name,description,scope,pattern,environment_id,provider_id,source,mode,hosts)
            VALUES ({id},{workspace_id},{project_id},{name},{description},{scope},{pattern},{environment_id},{provider_id},{source},{mode},
                    ARRAY(SELECT jsonb_array_elements_text({hosts}::jsonb)))
            ON CONFLICT (id) DO UPDATE SET name=excluded.name,description=excluded.description,scope=excluded.scope,pattern=excluded.pattern,
            environment_id=excluded.environment_id,provider_id=excluded.provider_id,source=excluded.source,mode=excluded.mode,hosts=excluded.hosts,updated_at=now()
            WHERE project_secrets.workspace_id={workspace_id} AND project_secrets.project_id={project_id}"
        )
        .statement()
        .await?;
        db::query!(tx, "DELETE FROM secret_agents WHERE secret_id={id}").statement().await?;
        db::query!(
            tx,
            "INSERT INTO secret_agents(secret_id,agent_id)
             SELECT {id},value::uuid FROM jsonb_array_elements_text({agents}::jsonb)"
        )
        .statement()
        .await?;
        record_change(tx, workspace_id, &[secret_change(id, saved_action(secret_id))]).await?;

        Ok(id)
    })
    .await
}

pub async fn delete(workspace_id: Uuid, project_id: Uuid, secret_id: Uuid) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        if db::query!(
            tx,
            "DELETE FROM project_secrets WHERE id={secret_id} AND workspace_id={workspace_id} AND project_id={project_id}"
        )
        .delete()
        .await? == 0
        {
            return Err(laravel::abort(404));
        }
        record_change(tx, workspace_id, &[secret_change(secret_id, Action::Delete)]).await?;

        Ok(())
    })
    .await
}

// A runner can read every secret of its agent, so only a manager may connect one to an agent with grants.
pub async fn may_connect_runner(workspace_id: Uuid, agent_id: Uuid, person_id: Uuid) -> laravel::Result<bool> {
    db::query!(
        "SELECT NOT EXISTS (SELECT 1 FROM secret_agents a JOIN project_secrets s ON s.id=a.secret_id
             WHERE s.workspace_id={workspace_id} AND a.agent_id={agent_id})
         OR EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id={workspace_id} AND user_id={person_id}
             AND removed_at IS NULL AND role IN ('owner','admin'))"
    )
    .scalar::<bool>()
    .await
    .map(Option::unwrap_or_default)
}

pub async fn revoke_agent(
    tx: &mut db::Transaction<'_>,
    workspace_id: Uuid,
    agent_id: Uuid,
) -> laravel::Result<Vec<Change>> {
    let rows = db::query!(
        tx,
        "DELETE FROM secret_agents a USING project_secrets s
         WHERE a.secret_id=s.id AND s.workspace_id={workspace_id} AND a.agent_id={agent_id}
         RETURNING a.secret_id"
    )
    .delete_returning_all_as::<Uuid>()
    .await?;
    Ok(rows
        .into_iter()
        .map(|secret_id| secret_change(secret_id, Action::Update))
        .collect())
}

fn secret_change(secret_id: Uuid, action: Action) -> Change {
    Change {
        model: "project_secrets",
        id: secret_id,
        action,
    }
}

fn saved_action(id: Option<Uuid>) -> Action {
    if id.is_some() { Action::Update } else { Action::Insert }
}

fn valid_host(host: &str) -> bool {
    const MAX_LABEL: usize = 63;
    host.len() <= MAX_HOST
        && host.parse::<Ipv4Addr>().is_err()
        && host.split('.').all(|label| {
            !label.is_empty()
                && label.len() <= MAX_LABEL
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
        })
}

#[derive(db::FromRow)]
struct Match {
    id: Uuid,
    name: String,
    environment: Option<String>,
    scope: String,
    pattern: Option<String>,
    description: String,
    mode: String,
    hosts: db::Json<Vec<String>>,
    provider_id: Option<Uuid>,
    source: Option<String>,
}

pub struct Session {
    pub workspace_id: Uuid,
    pub agent_id: Uuid,
    pub project_id: Uuid,
    pub session_id: Uuid,
}

enum Lookup<'a> {
    Check(Uuid),
    List(Uuid),
    Get(Uuid, &'a str),
}

async fn matching_secrets(workspace_id: Uuid, project_id: Uuid, lookup: Lookup<'_>) -> laravel::Result<Vec<Match>> {
    let (check_id, agent_id, wanted, limit) = match lookup {
        Lookup::Check(id) => (Some(id), None, None, 1),
        Lookup::List(agent_id) => (None, Some(agent_id), None, MAX_RESULTS),
        Lookup::Get(agent_id, name) => (None, Some(agent_id), Some(name), 1),
    };
    // Rank before checking access so a denied exact rule cannot expose a broader match.
    db::query!(
            "WITH candidates AS (
            SELECT s.id, concat(e.name || '/',s.name) AS name,e.name AS environment,
                   CASE s.scope WHEN 'pattern' THEN 1 WHEN 'previews' THEN 2 ELSE 0 END AS priority
            FROM project_secrets s LEFT JOIN environments e ON e.workspace_id=s.workspace_id AND e.project_id=s.project_id AND
             (e.id=s.environment_id OR (s.scope='previews' AND e.pull_request_url IS NOT NULL)
             OR (s.scope='pattern' AND e.name LIKE replace(replace(replace(replace(s.pattern,'!','!!'),'%','!%'),'_','!_'),'*','%') ESCAPE '!'))
            WHERE s.workspace_id={workspace_id} AND s.project_id={project_id}
            AND ({check_id}::uuid IS NULL OR s.id={check_id})
            AND ({check_id}::uuid IS NOT NULL OR s.scope='project' OR e.id IS NOT NULL)
            AND ({wanted}::text IS NULL OR concat(e.name || '/',s.name)={wanted})
        ), ranked AS (
            SELECT *,rank() OVER (PARTITION BY name ORDER BY priority) AS position,
                   count(*) OVER (PARTITION BY name,priority) AS ties FROM candidates
        )
        SELECT r.id,r.name,r.environment,s.scope,s.pattern,s.description,s.mode,to_jsonb(s.hosts) AS hosts,s.provider_id,
               CASE WHEN {wanted}::text IS NOT NULL OR {check_id}::uuid IS NOT NULL THEN s.source END AS source
        FROM ranked r JOIN project_secrets s ON s.id=r.id
        WHERE r.position=1 AND r.ties=1 AND (s.id={check_id}
            OR EXISTS (SELECT 1 FROM secret_agents a WHERE a.secret_id=s.id AND a.agent_id={agent_id}))
        ORDER BY r.name LIMIT {limit}"
        )
        .select_as::<Match>()
        .await
}

#[derive(Serialize)]
pub struct SessionSecret {
    name: String,
    description: String,
    mode: String,
    hosts: db::Json<Vec<String>>,
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum SecretResult {
    Hosts { mode: String, hosts: db::Json<Vec<String>> },
    Value { mode: String, value: String },
}

impl Session {
    pub async fn list(&self) -> laravel::Result<Vec<SessionSecret>> {
        Ok(
            matching_secrets(self.workspace_id, self.project_id, Lookup::List(self.agent_id))
                .await?
                .into_iter()
                .map(|s| SessionSecret {
                    name: s.name,
                    description: s.description,
                    mode: s.mode,
                    hosts: s.hosts,
                })
                .collect(),
        )
    }

    pub async fn get(&self, name: &str, host: Option<&str>) -> laravel::Result<SecretResult> {
        let matched = matching_secrets(self.workspace_id, self.project_id, Lookup::Get(self.agent_id, name))
            .await?
            .pop();
        let secret_id = matched.as_ref().map(|s| s.id);
        let operation = if host.is_some() { "resolve" } else { "get" };
        let response = match matched {
            Some(s) if s.mode == "proxy" && host.is_none() => Ok(SecretResult::Hosts {
                mode: s.mode,
                hosts: s.hosts,
            }),
            Some(s) if host.is_none_or(|host| s.mode == "proxy" && s.hosts.iter().any(|allowed| allowed == host)) => s
                .value(self.workspace_id, true)
                .await
                .map(|value| SecretResult::Value { mode: s.mode, value }),
            _ => Err(laravel::abort(403)),
        };
        let Self {
            workspace_id,
            project_id,
            agent_id,
            session_id,
        } = self;
        let result = if response.is_ok() { "allowed" } else { "failed" };
        db::query!(
            "INSERT INTO secret_access (workspace_id,project_id,agent_id,session_id,secret_id,operation,result)
            VALUES ({workspace_id},{project_id},{agent_id},{session_id},{secret_id},{operation},{result})"
        )
        .statement()
        .await?;
        response
    }
}
