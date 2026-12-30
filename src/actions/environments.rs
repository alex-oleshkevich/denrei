use laravel::db::{self, Transaction};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use serde::Serialize;
use serde_json::{Value, json};

use crate::actions::deployments::{DeploymentData, IssueRef};
use crate::actions::members::lock_workspace;
use crate::actions::projects::{ProjectScope, find_project};
use crate::actions::webhook_deliveries::queue_event;
use crate::models::Environment;
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change};

const ENVIRONMENT_LIMIT: i64 = 500;
const NAME_LENGTH: usize = 60;

#[laravel::input]
#[validate(authenticated)]
pub struct NewEnvironment {
    #[validate(max_length(60), NoHiddenCharacters)]
    pub name: String,
    #[validate(max_length(2048), url, NoHiddenCharacters)]
    pub url: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct EnvironmentChange {
    #[validate(max_length(60), NoHiddenCharacters)]
    pub name: Sometimes<String>,
    #[validate(max_length(2048), url, NoHiddenCharacters)]
    pub url: Sometimes<Option<String>>,
}

#[derive(db::FromRow, Serialize)]
pub struct EnvironmentView {
    environment_id: Uuid,
    project_id: Uuid,
    name: String,
    url: Option<String>,
    pull_request_url: Option<String>,
    issue: Option<db::Json<IssueRef>>,
    latest_deployment: Option<db::Json<DeploymentData>>,
    live_deployment: Option<db::Json<DeploymentData>>,
    created_at: Timestamp,
    updated_at: Timestamp,
}

#[derive(db::FromRow, Serialize)]
pub struct IssueEnvironment {
    environment_id: Uuid,
    #[serde(skip)]
    project_id: Uuid,
    project_key: String,
    name: String,
    url: Option<String>,
    pull_request_url: Option<String>,
    latest_deployment: Option<db::Json<DeploymentData>>,
}

pub async fn environment_rows(
    workspace_id: Uuid,
    project_id: Uuid,
    environment_id: Option<Uuid>,
) -> laravel::Result<Vec<EnvironmentView>> {
    db::query!(
        "SELECT e.id AS environment_id, e.project_id, e.name, e.url, e.pull_request_url,
                (SELECT jsonb_build_object('issue_id', i.id, 'issue_key', p.key || '-' || i.number, 'title', i.title)
                 FROM repositories r
                 JOIN pull_requests pr ON pr.repository_id = r.id
                 JOIN pull_request_issues links ON links.pull_request_id = pr.id
                 JOIN issues i ON i.id = links.issue_id AND i.project_id = e.project_id AND i.deleted_at IS NULL
                 JOIN projects p ON p.id = i.project_id
                 WHERE r.workspace_id = e.workspace_id
                   AND pr.number = substring(e.pull_request_url FROM '[0-9]+$')::int
                   AND lower('https://github.com/' || r.path || '/pull/' || pr.number) = lower(e.pull_request_url)
                 ORDER BY i.number LIMIT 1) AS issue,
                (SELECT to_jsonb(d) || jsonb_build_object('deployment_id', d.id) FROM deployments d
                 WHERE d.environment_id = e.id
                 ORDER BY d.created_at DESC, d.id DESC LIMIT 1) AS latest_deployment,
                (SELECT to_jsonb(d) || jsonb_build_object('deployment_id', d.id) FROM deployments d
                 WHERE d.environment_id = e.id AND d.status = 'succeeded'
                 ORDER BY d.created_at DESC, d.id DESC LIMIT 1) AS live_deployment,
                e.created_at, e.updated_at
         FROM environments e
         WHERE e.workspace_id = {workspace_id} AND e.project_id = {project_id}
           AND ({environment_id}::uuid IS NULL OR e.id = {environment_id})
         ORDER BY (e.pull_request_url IS NOT NULL),
                  CASE WHEN e.pull_request_url IS NULL THEN e.created_at END,
                  e.created_at DESC, e.id
         LIMIT {ENVIRONMENT_LIMIT}"
    )
    .select_as::<EnvironmentView>()
    .await
}

/// An issue is in an environment that a deployment brought it to, or in the preview of its pull request.
pub async fn issue_environments(
    workspace_id: Uuid,
    issue_id: Uuid,
    scope: &ProjectScope,
) -> laravel::Result<Vec<IssueEnvironment>> {
    let mut environments = db::query!(
        "SELECT e.id AS environment_id, e.project_id, owner.key AS project_key, e.name, e.url, e.pull_request_url,
                (SELECT to_jsonb(d) || jsonb_build_object('deployment_id', d.id) FROM deployments d
                 WHERE d.environment_id = e.id
                 ORDER BY d.created_at DESC, d.id DESC LIMIT 1) AS latest_deployment
         FROM environments e
         JOIN projects owner ON owner.id = e.project_id
         WHERE e.workspace_id = {workspace_id}
           AND (EXISTS (SELECT 1 FROM environment_issues x
                        WHERE x.environment_id = e.id AND x.issue_id = {issue_id})
                OR lower(e.pull_request_url) IN (
                    SELECT lower('https://github.com/' || r.path || '/pull/' || pr.number)
                    FROM pull_request_issues links
                    JOIN pull_requests pr ON pr.id = links.pull_request_id AND pr.workspace_id = {workspace_id}
                    JOIN repositories r ON r.id = pr.repository_id AND r.workspace_id = {workspace_id}
                    WHERE links.issue_id = {issue_id}))
         ORDER BY (e.pull_request_url IS NOT NULL), e.created_at, e.id
         LIMIT {ENVIRONMENT_LIMIT}"
    )
    .select_as::<IssueEnvironment>()
    .await?;
    environments.retain(|environment| scope.allows(environment.project_id));

    Ok(environments)
}

pub async fn find_environment(
    workspace_id: Uuid,
    project_id: Uuid,
    environment_id: Uuid,
) -> laravel::Result<Environment> {
    Environment::first_where(
        Environment::workspace_id.eq(workspace_id)
            & Environment::project_id.eq(project_id)
            & Environment::id.eq(environment_id),
    )
    .await?
    .ok_or_else(|| laravel::abort(404))
}

pub async fn environment_named(project_id: Uuid, name: &str) -> laravel::Result<Option<Environment>> {
    Environment::query()
        .filter(Environment::project_id.eq(project_id))
        .filter(db::Condition::from(db::raw!(
            "lower(environments.name) = lower({name})"
        )))
        .first()
        .await
}

pub fn environment_name(name: &str, field: &str) -> laravel::Result<String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > NAME_LENGTH {
        return Err(InvalidInput::new()
            .with(field, "Enter a name from 1 to 60 characters.")
            .into());
    }

    Ok(name.to_owned())
}

pub fn environment_change(environment_id: Uuid, action: Action) -> Change {
    Change {
        model: "environments",
        id: environment_id,
        action,
    }
}

async fn ensure_name_is_free(project_id: Uuid, environment_id: Option<Uuid>, name: &str) -> laravel::Result<()> {
    let taken = environment_named(project_id, name)
        .await?
        .is_some_and(|environment| Some(environment.id) != environment_id);
    if taken {
        return Err(InvalidInput::new().with("name", "This name is already used.").into());
    }

    Ok(())
}

async fn environment_view(environment: &Environment) -> laravel::Result<EnvironmentView> {
    environment_rows(environment.workspace_id, environment.project_id, Some(environment.id))
        .await?
        .pop()
        .ok_or_else(|| laravel::abort(404))
}

pub async fn create_environment(
    workspace_id: Uuid,
    project_id: Uuid,
    input: NewEnvironment,
) -> laravel::Result<EnvironmentView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        find_project(workspace_id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let name = environment_name(&input.name, "name")?;
        ensure_name_is_free(project_id, None, &name).await?;
        let environment = create!(Environment {
            workspace_id,
            project_id,
            name,
            url: input.url,
            pull_request_url: None
        })
        .await?;
        let view = environment_view(&environment).await?;
        record_change(tx, workspace_id, &[environment_change(environment.id, Action::Insert)]).await?;

        Ok(view)
    })
    .await
}

pub async fn update_environment(
    workspace_id: Uuid,
    project_id: Uuid,
    environment_id: Uuid,
    change: EnvironmentChange,
) -> laravel::Result<EnvironmentView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut environment = find_environment(workspace_id, project_id, environment_id).await?;
        let name = environment_name(change.name.present().unwrap_or(&environment.name), "name")?;
        ensure_name_is_free(project_id, Some(environment_id), &name).await?;
        let url = change.url.present().cloned().unwrap_or_else(|| environment.url.clone());
        update!(environment { name, url }).await?;
        let view = environment_view(&environment).await?;
        record_change(tx, workspace_id, &[environment_change(environment_id, Action::Update)]).await?;

        Ok(view)
    })
    .await
}

pub fn environment_item(environment: &Environment) -> Value {
    json!({
        "environment_id": environment.id,
        "name": environment.name,
        "url": environment.url,
        "pull_request_url": environment.pull_request_url,
    })
}

/// Records the change, so it must be the last statement of the transaction.
pub async fn remove_environment(
    tx: &mut Transaction<'_>,
    environment: &Environment,
    actor_id: Uuid,
) -> laravel::Result<()> {
    let workspace_id = environment.workspace_id;
    db::query!(tx, "DELETE FROM environments WHERE id = {environment.id}")
        .statement()
        .await?;
    let fields = json!({ "environment": environment_item(environment) });
    queue_event(
        workspace_id,
        environment.project_id,
        actor_id,
        "environment.deleted",
        fields,
    )
    .await?;
    record_change(tx, workspace_id, &[environment_change(environment.id, Action::Delete)]).await?;

    Ok(())
}

pub async fn delete_environment(
    workspace_id: Uuid,
    project_id: Uuid,
    environment_id: Uuid,
    actor_id: Uuid,
) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let environment = find_environment(workspace_id, project_id, environment_id).await?;

        remove_environment(tx, &environment, actor_id).await
    })
    .await
}
