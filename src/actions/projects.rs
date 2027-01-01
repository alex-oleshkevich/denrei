use std::collections::HashMap;

use laravel::db::{self, Json};
use laravel::model::update;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::{InvalidInput, Sometimes, invalid};
use serde::Serialize;
use tracing::error;

use crate::actions::files::{drop_orphaned_references, mark_project_files, project_reference_ids, purge_file};
use crate::actions::members::lock_workspace;
use crate::actions::pull_requests::delete_orphaned_pull_requests;
use crate::actions::release_versions::CalverFormat;
use crate::models::{AiProvider, Hue, Project, VersionScheme};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change};

pub const MAX_CONNECTION_PROJECTS: usize = 100;

// purge_file re-checks deleted_at < cutoff, so the cutoff must sit after the mark.
const PURGE_AFTER_MARK_SECONDS: i64 = 1;

#[laravel::input]
#[validate(authenticated)]
pub struct ProjectChange {
    #[validate(required, max_length(64), NoHiddenCharacters)]
    pub name: Sometimes<String>,
    #[validate(required, regex(r"\A[A-Z][A-Z0-9]{1,4}\z"))]
    pub key: Sometimes<String>,
    pub hue: Sometimes<Hue>,
    pub close_on_merge: Sometimes<bool>,
    pub version_scheme: Sometimes<VersionScheme>,
    #[validate(required, max_length(64), NoHiddenCharacters)]
    pub calver_format: Sometimes<String>,
    pub require_passed_criteria: Sometimes<bool>,
    pub wake_on_ci_errors: Sometimes<bool>,
    pub wake_on_reviews: Sometimes<bool>,
    pub assistant_provider_id: Sometimes<Option<Uuid>>,
    #[validate(max_length(100), NoHiddenCharacters)]
    pub assistant_model: Sometimes<Option<String>>,
    #[validate(max_length(100), NoHiddenCharacters)]
    pub assistant_effort: Sometimes<Option<String>>,
}

#[derive(Serialize)]
pub struct ProjectView {
    pub(crate) project_id: Uuid,
    pub(crate) key: String,
    pub(crate) name: String,
    pub(crate) hue: Hue,
    pub(crate) close_on_merge: bool,
    pub(crate) version_scheme: VersionScheme,
    pub(crate) calver_format: String,
    pub(crate) require_passed_criteria: bool,
    pub(crate) wake_on_ci_errors: bool,
    pub(crate) wake_on_reviews: bool,
    pub(crate) assistant_provider_id: Option<Uuid>,
    pub(crate) assistant_model: Option<String>,
    pub(crate) assistant_effort: Option<String>,
    pub(crate) repositories: Vec<ProjectRepositoryView>,
}

#[derive(Serialize)]
pub struct ProjectRepositoryView {
    repository_id: Uuid,
    path: String,
}

impl From<&Project> for ProjectView {
    fn from(project: &Project) -> Self {
        let mut repositories: Vec<ProjectRepositoryView> = project
            .repositories
            .iter()
            .map(|repository| ProjectRepositoryView {
                repository_id: repository.id,
                path: repository.path.clone(),
            })
            .collect();
        repositories.sort_by(|first, second| first.path.cmp(&second.path));

        Self {
            project_id: project.id,
            key: project.key.clone(),
            name: project.name.clone(),
            hue: project.hue,
            close_on_merge: project.close_on_merge,
            version_scheme: project.version_scheme,
            calver_format: project.calver_format.clone(),
            require_passed_criteria: project.require_passed_criteria,
            wake_on_ci_errors: project.wake_on_ci_errors,
            wake_on_reviews: project.wake_on_reviews,
            assistant_provider_id: project.assistant_provider_id,
            assistant_model: project.assistant_model.clone(),
            assistant_effort: project.assistant_effort.clone(),
            repositories,
        }
    }
}

pub async fn find_project(workspace_id: Uuid, project_id: Uuid) -> laravel::Result<Option<Project>> {
    Project::first_where(Project::workspace_id.eq(workspace_id) & Project::id.eq(project_id)).await
}

pub(super) async fn projects_by_id(
    workspace_id: Uuid,
    project_ids: Vec<Uuid>,
) -> laravel::Result<HashMap<Uuid, Project>> {
    Ok(Project::query()
        .with(Project::repositories)
        .filter(Project::workspace_id.eq(workspace_id) & Project::id.is_in(project_ids))
        .get()
        .await?
        .into_iter()
        .map(|project| (project.id, project))
        .collect())
}

pub(super) async fn ensure_project(workspace_id: Uuid, project_id: Uuid) -> laravel::Result<()> {
    if find_project(workspace_id, project_id).await?.is_none() {
        invalid!(project_id => "The project does not exist in this workspace.");
    }

    Ok(())
}

pub async fn find_project_by_key(workspace_id: Uuid, key: &str) -> laravel::Result<Option<Project>> {
    Project::first_where(Project::workspace_id.eq(workspace_id) & Project::key.eq(key.to_uppercase())).await
}

#[derive(Clone, Debug, Default, PartialEq)]
pub enum ProjectScope {
    #[default]
    All,
    Only(Vec<Uuid>),
}

impl ProjectScope {
    pub fn of(project_ids: Option<&Json<Vec<Uuid>>>) -> Self {
        project_ids.map_or(Self::All, |ids| Self::Only(ids.0.clone()))
    }

    pub fn allows(&self, project_id: Uuid) -> bool {
        match self {
            Self::All => true,
            Self::Only(ids) => ids.contains(&project_id),
        }
    }

    pub fn allows_home(&self, project_id: Option<Uuid>) -> bool {
        match project_id {
            Some(project_id) => self.allows(project_id),
            None => *self == Self::All,
        }
    }

    pub fn project_ids(&self) -> Option<Vec<Uuid>> {
        match self {
            Self::All => None,
            Self::Only(ids) => Some(ids.clone()),
        }
    }

    pub fn sql_args(&self) -> (bool, String) {
        match self {
            Self::All => (true, String::new()),
            Self::Only(ids) => (false, ids.iter().map(Uuid::to_string).collect::<Vec<_>>().join(",")),
        }
    }
}

pub async fn list_projects(workspace_id: Uuid, scope: &ProjectScope) -> laravel::Result<Vec<Project>> {
    Project::query()
        .with(Project::repositories)
        .filter(Project::workspace_id.eq(workspace_id))
        .filter(scope.project_ids().map(|ids| Project::id.is_in(ids)))
        .order_by(Project::name.asc())
        .order_by(Project::id.asc())
        .get()
        .await
}

pub async fn checked_project_ids(
    workspace_id: Uuid,
    project_ids: Option<Vec<Uuid>>,
) -> laravel::Result<Option<Json<Vec<Uuid>>>> {
    let Some(mut ids) = project_ids else {
        return Ok(None);
    };
    let invalid = || InvalidInput::new().with("project_ids", "Choose one or more projects of this workspace.");
    ids.sort_unstable();
    ids.dedup();
    if ids.is_empty() || ids.len() > MAX_CONNECTION_PROJECTS {
        return Err(invalid().into());
    }
    let found = Project::query()
        .filter(Project::workspace_id.eq(workspace_id) & Project::id.is_in(ids.clone()))
        .get()
        .await?
        .len();
    if found != ids.len() {
        return Err(invalid().into());
    }

    Ok(Some(Json(ids)))
}

pub async fn ensure_key_is_free(workspace_id: Uuid, key: &str, except: Option<Uuid>) -> laravel::Result<()> {
    let holder = Project::first_where(Project::workspace_id.eq(workspace_id) & Project::key.eq(key)).await?;
    if holder.is_some_and(|holder| Some(holder.id) != except) {
        return Err(InvalidInput::new().with("key", "This key is already in use.").into());
    }

    Ok(())
}

async fn assistant_defaults(
    project: &Project,
    change: &ProjectChange,
) -> laravel::Result<(Option<Uuid>, Option<String>, Option<String>)> {
    let assistant_provider_id = change
        .assistant_provider_id
        .present()
        .copied()
        .unwrap_or(project.assistant_provider_id);
    let provider_changed = assistant_provider_id != project.assistant_provider_id;
    let assistant_default = |field: &str, input: &Sometimes<Option<String>>, current: &Option<String>| match input {
        Sometimes::Present(Some(value)) if value.trim().is_empty() => {
            Err(InvalidInput::new().with(field, "Enter a non-blank value."))
        }
        Sometimes::Present(value) => Ok(value.clone()),
        Sometimes::Missing if provider_changed => Ok(None),
        Sometimes::Missing => Ok(current.clone()),
    };
    let assistant_model = assistant_default("assistant_model", &change.assistant_model, &project.assistant_model)?;
    let assistant_effort = assistant_default("assistant_effort", &change.assistant_effort, &project.assistant_effort)?;

    if let Some(provider_id) = assistant_provider_id {
        if assistant_model.is_none() {
            invalid!(assistant_model => "Choose a model.");
        }
        if provider_changed
            && !AiProvider::query()
                .filter(AiProvider::workspace_id.eq(project.workspace_id) & AiProvider::id.eq(provider_id))
                .exists()
                .await?
        {
            invalid!(assistant_provider_id => "Choose a provider in this workspace.");
        }
    } else if assistant_model.is_some() || assistant_effort.is_some() {
        invalid!(assistant_provider_id => "Choose a provider.");
    }

    Ok((assistant_provider_id, assistant_model, assistant_effort))
}

pub async fn update_project(
    workspace_id: Uuid,
    project_id: Uuid,
    change: &ProjectChange,
) -> laravel::Result<ProjectView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut project = find_project(workspace_id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let key = change.key.present().unwrap_or(&project.key).clone();
        let name = change.name.present().unwrap_or(&project.name).clone();
        let hue = change.hue.present().copied().unwrap_or(project.hue);
        let close_on_merge = change
            .close_on_merge
            .present()
            .copied()
            .unwrap_or(project.close_on_merge);
        let version_scheme = change
            .version_scheme
            .present()
            .copied()
            .unwrap_or(project.version_scheme);
        let calver_format = change
            .calver_format
            .present()
            .unwrap_or(&project.calver_format)
            .trim()
            .to_owned();
        if change.calver_format.present().is_some() && CalverFormat::parse(&calver_format).is_none() {
            return Err(InvalidInput::new()
                .with("calver_format", "The format must contain a date token and PATCH.")
                .into());
        }
        let require_passed_criteria = change
            .require_passed_criteria
            .present()
            .copied()
            .unwrap_or(project.require_passed_criteria);
        let wake_on_ci_errors = change
            .wake_on_ci_errors
            .present()
            .copied()
            .unwrap_or(project.wake_on_ci_errors);
        let wake_on_reviews = change
            .wake_on_reviews
            .present()
            .copied()
            .unwrap_or(project.wake_on_reviews);
        let (assistant_provider_id, assistant_model, assistant_effort) = assistant_defaults(&project, change).await?;

        ensure_key_is_free(workspace_id, &key, Some(project.id)).await?;
        update!(project {
            name,
            key,
            hue,
            close_on_merge,
            version_scheme,
            calver_format,
            require_passed_criteria,
            wake_on_ci_errors,
            wake_on_reviews,
            assistant_provider_id,
            assistant_model,
            assistant_effort
        })
        .await?;
        let change = Change {
            model: "projects",
            id: project.id,
            action: Action::Update,
        };
        record_change(tx, workspace_id, &[change]).await?;
        project.load(Project::repositories).await?;

        Ok(ProjectView::from(&project))
    })
    .await
}

pub async fn delete_project(workspace_id: Uuid, project_id: Uuid) -> laravel::Result<()> {
    let marked_at = laravel::now().timestamp();
    let files = db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let project = find_project(workspace_id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let reference_ids = project_reference_ids(project.id).await?;
        let mut files = mark_project_files(project.id, marked_at).await?;

        Project::query().filter(Project::id.eq(project.id)).delete().await?;
        delete_orphaned_pull_requests(workspace_id).await?;
        files.extend(drop_orphaned_references(&reference_ids, marked_at).await?);
        let change = Change {
            model: "projects",
            id: project.id,
            action: Action::Delete,
        };
        record_change(tx, workspace_id, &[change]).await?;

        Ok(files)
    })
    .await?;

    let cutoff = marked_at.plus(PURGE_AFTER_MARK_SECONDS.seconds());
    for file in files {
        let file_id = file.id;
        if let Err(error) = purge_file(file, cutoff).await {
            error!(file_id = %file_id, error = %format_args!("{error:#}"), "file purge after project delete failed");
        }
    }

    Ok(())
}
