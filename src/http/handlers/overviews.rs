use laravel::prelude::*;

use crate::actions::overviews::{OverviewView, OverviewWriter, overview_view, set_overview_writer};
use crate::actions::projects::find_project_by_key;
use crate::http::handlers::workspaces::{SlugParam, human_workspace};
use crate::models::{Project, User, Workspace};

#[laravel::query]
pub struct Place {
    project: Option<String>,
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Query(place): Query<Place>,
) -> laravel::Result<Json<OverviewView>> {
    let (workspace, project) = find_place(&user, &slug, place).await?;
    let project_id = project.map(|project| project.id);

    Ok(Json(overview_view(&workspace, project_id, user.id).await?))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Query(place): Query<Place>,
    Valid(writer): Valid<OverviewWriter>,
) -> laravel::Result<Json<OverviewView>> {
    let (workspace, project) = find_place(&user, &slug, place).await?;
    set_overview_writer(workspace.id, &user, project.as_ref(), writer).await?;
    let project_id = project.map(|project| project.id);

    Ok(Json(overview_view(&workspace, project_id, user.id).await?))
}

async fn find_place(user: &User, slug: &str, place: Place) -> laravel::Result<(Workspace, Option<Project>)> {
    let workspace = human_workspace(user, slug).await?;
    let project = match place.project {
        Some(key) => Some(
            find_project_by_key(workspace.id, &key)
                .await?
                .ok_or_else(|| laravel::abort(404))?,
        ),
        None => None,
    };

    Ok((workspace, project))
}
