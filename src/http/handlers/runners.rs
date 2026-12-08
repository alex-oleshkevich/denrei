use laravel::prelude::*;
use laravel::str::Uuid;
use serde::{Deserialize, Serialize};

use crate::actions::members::manager;
use crate::actions::runners::{RunnerView, delete_runner, runner_views};
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

#[derive(Serialize)]
pub struct RunnerDeleted {
    sync_id: i64,
}

#[derive(Deserialize)]
pub struct RunnerParams {
    slug: SlugParam,
    runner_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
) -> laravel::Result<Json<Vec<RunnerView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(runner_views(workspace.id).await?))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(RunnerParams {
        slug: SlugParam(slug),
        runner_id,
    }): Params<RunnerParams>,
) -> laravel::Result<Json<RunnerDeleted>> {
    let (workspace, _) = manager(&user, &slug).await?;

    Ok(Json(RunnerDeleted {
        sync_id: delete_runner(workspace.id, runner_id).await?,
    }))
}
