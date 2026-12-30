use std::sync::LazyLock;

use laravel::db;
use laravel::model::{create, update};
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::InvalidInput;
use laravel::validation::regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::actions::environments::{
    environment_change, environment_item, environment_name, environment_named, remove_environment,
};
use crate::actions::members::lock_workspace;
use crate::actions::projects::find_project;
use crate::actions::webhook_deliveries::queue_event;
use crate::models::{Deployment, DeploymentStatus, Environment};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, record_change};

const DEPLOYMENTS_PER_PAGE: usize = 50;

static PULL_REQUEST_URL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\Ahttps://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/pull/[0-9]{1,9}\z")
        .unwrap_or_else(|error| panic!("Invalid pull request pattern: {error}"))
});

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum ReportStatus {
    Running,
    Succeeded,
    Failed,
    Removed,
}

#[laravel::input]
#[validate(authenticated)]
pub struct DeploymentReport {
    #[validate(max_length(60), NoHiddenCharacters)]
    pub environment: Option<String>,
    #[validate(max_length(2048))]
    pub pull_request: Option<String>,
    pub status: ReportStatus,
    #[validate(max_length(2048), url, NoHiddenCharacters)]
    pub url: Option<String>,
    #[validate(max_length(255), NoHiddenCharacters)]
    pub r#ref: Option<String>,
    #[validate(regex(r"\A[0-9a-fA-F]{7,64}\z"))]
    pub sha: Option<String>,
    #[validate(max_items(500))]
    pub issues: Option<Vec<String>>,
    #[validate(max_length(4000))]
    pub error: Option<String>,
    #[validate(max_length(2048), url, NoHiddenCharacters)]
    pub log_url: Option<String>,
}

#[derive(Deserialize, Serialize)]
pub struct IssueRef {
    issue_id: Uuid,
    issue_key: String,
    title: String,
}

#[derive(Deserialize, Serialize)]
pub struct DeploymentData {
    deployment_id: Uuid,
    environment_id: Uuid,
    status: DeploymentStatus,
    r#ref: Option<String>,
    sha: Option<String>,
    error: Option<String>,
    log_url: Option<String>,
    actor_id: Option<Uuid>,
    created_at: Timestamp,
    started_at: Option<Timestamp>,
    finished_at: Option<Timestamp>,
}

#[derive(Deserialize, Serialize)]
pub struct DeploymentView {
    #[serde(flatten)]
    deployment: DeploymentData,
    /// The issues that this deployment brought.
    issues: Vec<IssueRef>,
}

#[derive(Serialize)]
pub struct DeploymentsPage {
    deployments: Vec<DeploymentView>,
    next_cursor: Option<Uuid>,
}

#[derive(Default)]
pub struct DeploymentFilter {
    pub environment_id: Option<Uuid>,
    pub cursor: Option<Uuid>,
}

async fn deployment_rows(
    workspace_id: Uuid,
    project_id: Uuid,
    deployment_id: Option<Uuid>,
    filter: DeploymentFilter,
) -> laravel::Result<Vec<DeploymentView>> {
    let DeploymentFilter { environment_id, cursor } = filter;
    let limit = DEPLOYMENTS_PER_PAGE as i64 + 1;
    let rows = db::query!(
        "SELECT to_jsonb(d) || jsonb_build_object('deployment_id', d.id, 'issues', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                               'issue_id', i.id, 'issue_key', p.key || '-' || i.number, 'title', i.title)
                           ORDER BY i.number)
                    FROM deployment_issues x
                    JOIN issues i ON i.id = x.issue_id AND i.deleted_at IS NULL
                    JOIN projects p ON p.id = i.project_id
                    WHERE x.deployment_id = d.id), '[]'::jsonb))
         FROM deployments d
         JOIN environments e ON e.id = d.environment_id
         WHERE e.workspace_id = {workspace_id} AND e.project_id = {project_id}
           AND ({deployment_id}::uuid IS NULL OR d.id = {deployment_id})
           AND ({environment_id}::uuid IS NULL OR d.environment_id = {environment_id})
           AND ({cursor}::uuid IS NULL OR
                (d.created_at, d.id) < (SELECT created_at, id FROM deployments WHERE id = {cursor}))
         ORDER BY d.created_at DESC, d.id DESC
         LIMIT {limit}"
    )
    .select_as::<(db::Json<DeploymentView>,)>()
    .await?;

    Ok(rows.into_iter().map(|(row,)| row.0).collect())
}

pub async fn deployments_page(
    workspace_id: Uuid,
    project_id: Uuid,
    filter: DeploymentFilter,
) -> laravel::Result<DeploymentsPage> {
    let mut deployments = deployment_rows(workspace_id, project_id, None, filter).await?;
    let has_more = deployments.len() > DEPLOYMENTS_PER_PAGE;
    deployments.truncate(DEPLOYMENTS_PER_PAGE);
    let next_cursor = deployments
        .last()
        .filter(|_| has_more)
        .map(|last| last.deployment.deployment_id);

    Ok(DeploymentsPage {
        deployments,
        next_cursor,
    })
}

pub async fn deployment_view(
    workspace_id: Uuid,
    project_id: Uuid,
    deployment_id: Uuid,
) -> laravel::Result<DeploymentView> {
    deployment_rows(
        workspace_id,
        project_id,
        Some(deployment_id),
        DeploymentFilter::default(),
    )
    .await?
    .pop()
    .ok_or_else(|| laravel::abort(404))
}

fn invalid(field: &str, message: impl Into<String>) -> laravel::Error {
    InvalidInput::new().with(field, message.into()).into()
}

fn pull_request_url(url: &str) -> laravel::Result<String> {
    let url = url.trim();
    let url = url.strip_suffix('/').unwrap_or(url);
    if !PULL_REQUEST_URL.is_match(url) {
        return Err(invalid(
            "pull_request",
            "Use https://github.com/{owner}/{repo}/pull/{number}.",
        ));
    }

    Ok(url.to_owned())
}

/// A report that names an environment. `None` means that a preview was removed.
pub async fn report_deployment(
    workspace_id: Uuid,
    project_id: Uuid,
    actor_id: Uuid,
    report: DeploymentReport,
) -> laravel::Result<Option<DeploymentView>> {
    let pull_request = report.pull_request.as_deref().map(pull_request_url).transpose()?;

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        find_project(workspace_id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let name = environment_name(report.environment.as_deref().unwrap_or_default(), "environment")?;
        let environment = environment_named(project_id, &name).await?;
        let is_permanent = environment
            .as_ref()
            .is_some_and(|environment| environment.pull_request_url.is_none());
        let preview_of = environment
            .as_ref()
            .and_then(|environment| environment.pull_request_url.clone());

        // Two repositories of a project can have a pull request with the same number.
        if let (Some(known), Some(reported)) = (&preview_of, &pull_request)
            && !known.eq_ignore_ascii_case(reported)
        {
            return Err(invalid(
                "environment",
                format!("'{name}' is the preview of {known}. Use another name."),
            ));
        }

        if report.status == ReportStatus::Removed {
            let Some(environment) = environment else {
                return Ok(None);
            };
            if is_permanent {
                return Err(invalid("environment", "Only a preview can be removed."));
            }
            remove_environment(tx, &environment, actor_id).await?;

            return Ok(None);
        }

        if is_permanent && pull_request.is_some() {
            return Err(invalid("pull_request", "This environment is not a preview."));
        }
        let (mut environment, action) = match (environment, pull_request) {
            (Some(environment), _) => (environment, Action::Update),
            (None, Some(pull_request)) => {
                let preview = create!(Environment {
                    workspace_id,
                    project_id,
                    name,
                    url: None,
                    pull_request_url: Some(pull_request)
                })
                .await?;
                (preview, Action::Insert)
            }
            (None, None) => return Err(unknown_environment(project_id, &name).await?),
        };

        let (environment_id, now) = (environment.id, Timestamp::from(laravel::now()));
        db::query!(
            tx,
            "UPDATE deployments SET status = 'canceled', finished_at = {now}
             WHERE environment_id = {environment_id} AND status IN ('requested', 'running')"
        )
        .statement()
        .await?;
        let deployment = create!(Deployment {
            environment_id,
            status: DeploymentStatus::Requested,
            r#ref: None,
            sha: None,
            error: None,
            log_url: None,
            actor_id: Some(actor_id),
            started_at: None,
            finished_at: None
        })
        .await?;
        let deployment_id = deployment.id;
        apply_report(&mut environment, deployment, &report).await?;
        let view = deployment_view(workspace_id, project_id, deployment_id).await?;
        queue_deployment_event(&environment, &view, actor_id).await?;
        record_change(tx, workspace_id, &[environment_change(environment_id, action)]).await?;

        Ok(Some(view))
    })
    .await
}

/// A report for a deployment that exists.
pub async fn report_progress(
    workspace_id: Uuid,
    project_id: Uuid,
    deployment_id: Uuid,
    actor_id: Uuid,
    report: DeploymentReport,
) -> laravel::Result<DeploymentView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let view = deployment_view(workspace_id, project_id, deployment_id).await?;
        let reported = match report.status {
            ReportStatus::Running => DeploymentStatus::Running,
            ReportStatus::Succeeded => DeploymentStatus::Succeeded,
            ReportStatus::Failed => DeploymentStatus::Failed,
            ReportStatus::Removed => return Err(invalid("status", "Report removed with the environment name.")),
        };
        let is_news = view.deployment.status != reported;
        match view.deployment.status {
            DeploymentStatus::Requested | DeploymentStatus::Running => {}
            DeploymentStatus::Canceled => {
                return Err(laravel::abort_with(409, "A newer deployment replaced this one."));
            }
            // A repeated report is a retry of one whose reply got lost.
            finished if finished == reported => return Ok(view),
            _ => return Err(laravel::abort_with(409, "This deployment is already finished.")),
        }

        let deployment = Deployment::find(deployment_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let environment_id = deployment.environment_id;
        let mut environment = Environment::find(environment_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        apply_report(&mut environment, deployment, &report).await?;
        let view = deployment_view(workspace_id, project_id, deployment_id).await?;
        if is_news {
            queue_deployment_event(&environment, &view, actor_id).await?;
        }
        record_change(tx, workspace_id, &[environment_change(environment_id, Action::Update)]).await?;

        Ok(view)
    })
    .await
}

async fn queue_deployment_event(
    environment: &Environment,
    view: &DeploymentView,
    actor_id: Uuid,
) -> laravel::Result<()> {
    let event = match view.deployment.status {
        DeploymentStatus::Running => "deployment.started",
        DeploymentStatus::Succeeded => "deployment.succeeded",
        DeploymentStatus::Failed => "deployment.failed",
        DeploymentStatus::Requested | DeploymentStatus::Canceled => return Ok(()),
    };
    let fields = json!({ "deployment": view, "environment": environment_item(environment) });

    queue_event(
        environment.workspace_id,
        environment.project_id,
        actor_id,
        event,
        fields,
    )
    .await
}

async fn unknown_environment(project_id: Uuid, name: &str) -> laravel::Result<laravel::Error> {
    let names = db::query!(
        "SELECT COALESCE(string_agg(name, ', ' ORDER BY created_at), '') FROM environments
         WHERE project_id = {project_id}"
    )
    .scalar::<String>()
    .await?
    .unwrap_or_default();
    let valid = if names.is_empty() {
        "This project has none: an owner or admin creates one in the app.".to_owned()
    } else {
        format!("Valid: {names}.")
    };

    Ok(invalid(
        "environment",
        format!("Unknown environment '{name}'. {valid} A preview needs pull_request."),
    ))
}

async fn apply_report(
    environment: &mut Environment,
    mut deployment: Deployment,
    report: &DeploymentReport,
) -> laravel::Result<()> {
    let now = Timestamp::from(laravel::now());
    let status = match report.status {
        ReportStatus::Succeeded => DeploymentStatus::Succeeded,
        ReportStatus::Failed => DeploymentStatus::Failed,
        _ => DeploymentStatus::Running,
    };
    let r#ref = report.r#ref.clone().or_else(|| deployment.r#ref.clone());
    let sha = report
        .sha
        .as_ref()
        .map(|sha| sha.to_ascii_lowercase())
        .or_else(|| deployment.sha.clone());
    let log_url = report.log_url.clone().or_else(|| deployment.log_url.clone());
    let error = (status == DeploymentStatus::Failed)
        .then(|| report.error.clone())
        .flatten();
    let started_at = deployment.started_at.or(Some(now));
    let finished_at = (status != DeploymentStatus::Running).then_some(now);
    update!(deployment {
        status,
        r#ref,
        sha,
        error,
        log_url,
        started_at,
        finished_at
    })
    .await?;

    if status != DeploymentStatus::Succeeded {
        return Ok(());
    }
    if let Some(url) = &report.url {
        let url = Some(url.clone());
        update!(environment { url }).await?;
    }

    let (environment_id, deployment_id) = (environment.id, deployment.id);
    // A commit that ran here before is a rollback: what later deployments brought is gone.
    if let Some(sha) = &deployment.sha {
        db::query!(
            "DELETE FROM environment_issues x USING deployments brought
             WHERE x.environment_id = {environment_id} AND brought.id = x.deployment_id
               AND (brought.created_at, brought.id) > (
                   SELECT created_at, id FROM deployments
                   WHERE environment_id = {environment_id} AND status = 'succeeded' AND sha = {sha}
                     AND id <> {deployment_id}
                   ORDER BY created_at DESC, id DESC LIMIT 1)"
        )
        .statement()
        .await?;
    }

    let keys = db::Json(report.issues.clone().unwrap_or_default());
    let (workspace_id, project_id) = (environment.workspace_id, environment.project_id);
    db::query!(
        "WITH brought AS (
             INSERT INTO environment_issues (environment_id, issue_id, deployment_id)
             SELECT {environment_id}, i.id, {deployment_id}
             FROM issues i
             JOIN projects p ON p.id = i.project_id
             WHERE i.workspace_id = {workspace_id} AND i.project_id = {project_id} AND i.deleted_at IS NULL
               AND p.key || '-' || i.number IN (SELECT upper(value) FROM jsonb_array_elements_text({keys}))
             ON CONFLICT DO NOTHING
             RETURNING deployment_id, issue_id
         )
         INSERT INTO deployment_issues (deployment_id, issue_id) SELECT deployment_id, issue_id FROM brought"
    )
    .statement()
    .await?;

    Ok(())
}
