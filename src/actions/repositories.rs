use std::collections::{HashMap, HashSet};

use laravel::db::{self, Condition};
use laravel::model::{row, update};
use laravel::str::Uuid;
use laravel::validation::InvalidInput;
use serde::Serialize;

use crate::actions::members::lock_workspace;
use crate::actions::projects::{ProjectView, find_project};
use crate::actions::pull_requests::active_installation;
use crate::http::github::{GithubRepository, installation_repositories};
use crate::models::{CodeHost, CodeHostState, Project, Repository};
use crate::sync::{Action, Change, record_change};

const MAX_PROJECT_REPOSITORIES: u64 = denrei_protocol::MAX_REPOSITORIES as u64;
const NO_ACCESS: &str = "GitHub does not give Denrei access to this repository.";

#[derive(Serialize)]
pub struct AvailableRepository {
    code_host_id: Uuid,
    host_repository_id: i64,
    path: String,
    project_id: Option<Uuid>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct RepositoryLink {
    code_host_id: Uuid,
    host_repository_id: i64,
}

pub async fn available_repositories(workspace_id: Uuid) -> laravel::Result<Vec<AvailableRepository>> {
    let linked: HashMap<(Uuid, i64), Uuid> = Repository::query()
        .filter(Repository::workspace_id.eq(workspace_id) & Repository::project_id.is_not_null())
        .get()
        .await?
        .into_iter()
        .filter_map(|row| Some(((row.code_host_id, row.host_repository_id), row.project_id?)))
        .collect();
    let hosts = CodeHost::query()
        .filter(CodeHost::workspace_id.eq(workspace_id) & CodeHost::state.eq(CodeHostState::Active))
        .get()
        .await?;

    let mut available = Vec::new();
    for host in hosts {
        for repository in installation_repositories(host.installation_id.parse()?).await? {
            available.push(AvailableRepository {
                code_host_id: host.id,
                host_repository_id: repository.id,
                path: repository.full_name,
                project_id: linked.get(&(host.id, repository.id)).copied(),
            });
        }
    }
    available.sort_by(|first, second| first.path.cmp(&second.path));

    Ok(available)
}

pub async fn link_repository(
    workspace_id: Uuid,
    project_id: Uuid,
    link: &RepositoryLink,
) -> laravel::Result<ProjectView> {
    let RepositoryLink {
        code_host_id,
        host_repository_id,
    } = *link;
    let host = CodeHost::first_where(
        CodeHost::id.eq(code_host_id)
            & CodeHost::workspace_id.eq(workspace_id)
            & CodeHost::state.eq(CodeHostState::Active),
    )
    .await?
    .ok_or_else(|| refusal(NO_ACCESS))?;
    let repository = installation_repositories(host.installation_id.parse()?)
        .await?
        .into_iter()
        .find(|repository| repository.id == host_repository_id)
        .ok_or_else(|| refusal(NO_ACCESS))?;

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut project = find_project(workspace_id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        if !active_installation(workspace_id, code_host_id, &host.installation_id).await? {
            return Err(refusal(NO_ACCESS).into());
        }
        let holder_id = Repository::first_where(
            Repository::code_host_id.eq(code_host_id) & Repository::host_repository_id.eq(host_repository_id),
        )
        .await?
        .and_then(|row| row.project_id);
        if holder_id != Some(project_id) {
            if let Some(holder_id) = holder_id
                && let Some(holder) = find_project(workspace_id, holder_id).await?
            {
                let message = format!("This repository already belongs to the project {}.", holder.name);
                return Err(refusal(message).into());
            }
            let count = Repository::query()
                .filter(Repository::project_id.eq(project_id))
                .count()
                .await?;
            if count >= MAX_PROJECT_REPOSITORIES {
                let message = format!("A project can have at most {MAX_PROJECT_REPOSITORIES} repositories.");
                return Err(refusal(message).into());
            }
        }

        Repository::upsert(
            [row!(Repository {
                id: laravel::str::uuid7(),
                workspace_id,
                code_host_id,
                host_repository_id,
                path: repository.full_name.as_str(),
                project_id,
            })],
            (Repository::code_host_id, Repository::host_repository_id),
            (Repository::path, Repository::project_id),
        )
        .await?;
        record_change(tx, workspace_id, &[project_change(project_id)]).await?;
        project.load(Project::repositories).await?;

        Ok(ProjectView::from(&project))
    })
    .await
}

pub async fn unlink_repository(workspace_id: Uuid, project_id: Uuid, repository_id: Uuid) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut repository = Repository::first_where(
            Repository::id.eq(repository_id)
                & Repository::workspace_id.eq(workspace_id)
                & Repository::project_id.eq(project_id),
        )
        .await?
        .ok_or_else(|| laravel::abort(404))?;
        update!(repository { project_id: None }).await?;
        record_change(tx, workspace_id, &[project_change(project_id)]).await?;

        Ok(())
    })
    .await
}

pub async fn unlink_lost_repositories(host: &CodeHost, lost: Condition) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(host.workspace_id).await?;
        let removed = Repository::query()
            .filter(Repository::code_host_id.eq(host.id) & Repository::project_id.is_not_null() & lost)
            .get()
            .await?;
        if removed.is_empty() {
            return Ok(());
        }

        let repository_ids: Vec<Uuid> = removed.iter().map(|repository| repository.id).collect();
        Repository::query()
            .filter(Repository::id.is_in(repository_ids))
            .update()
            .project_id(None::<Uuid>)
            .await?;
        let project_ids: HashSet<Uuid> = removed.iter().filter_map(|repository| repository.project_id).collect();
        let changes: Vec<Change> = project_ids.into_iter().map(project_change).collect();
        record_change(tx, host.workspace_id, &changes).await?;

        Ok(())
    })
    .await
}

pub async fn has_other_path(host: &CodeHost, host_repository_id: i64, path: &str) -> laravel::Result<bool> {
    Repository::query()
        .filter(
            Repository::code_host_id.eq(host.id)
                & Repository::host_repository_id.eq(host_repository_id)
                & Repository::path.ne(path),
        )
        .exists()
        .await
}

pub(crate) async fn follow_renames(
    workspace_id: Uuid,
    code_host_id: Uuid,
    current: Vec<GithubRepository>,
) -> laravel::Result<()> {
    let paths: HashMap<i64, String> = current.into_iter().map(|row| (row.id, row.full_name)).collect();

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let stored = Repository::query()
            .filter(Repository::code_host_id.eq(code_host_id))
            .get()
            .await?;
        let mut project_ids = HashSet::new();
        for mut repository in stored {
            let Some(path) = paths.get(&repository.host_repository_id) else {
                continue;
            };
            if *path == repository.path {
                continue;
            }
            project_ids.extend(repository.project_id);
            update!(repository { path: path.as_str() }).await?;
        }
        let changes: Vec<Change> = project_ids.into_iter().map(project_change).collect();
        if !changes.is_empty() {
            record_change(tx, workspace_id, &changes).await?;
        }

        Ok(())
    })
    .await
}

fn refusal(message: impl Into<String>) -> InvalidInput {
    InvalidInput::new().with("host_repository_id", message.into())
}

fn project_change(project_id: Uuid) -> Change {
    Change {
        model: "projects",
        id: project_id,
        action: Action::Update,
    }
}
