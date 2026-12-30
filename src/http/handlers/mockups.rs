use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::InvalidInput;
use serde::Deserialize;
use serde::de::DeserializeOwned;

use super::apps::workspace_id;
use super::workspaces::{SlugParam, human_workspace};
use crate::actions::mockups::comments::{CommentChange, NewComment, add_comment, change_comment};
use crate::actions::mockups::parts::PartEdit;
use crate::actions::mockups::variants::{undo_use_variant, use_variant};
use crate::actions::mockups::versions::{
    VersionSummary, VersionView, approve as approve_mockup, list_versions, restore_version, save_version, show_version,
    unapprove as unapprove_mockup,
};
use crate::actions::mockups::{
    CopyAs, Edited, MockupPage, MockupSummary, MockupView, NewMockup, PartMove, Previews, Replaced, change_mockup,
    copy_mockup, create_mockup, edit_mockup, find_mockup, list_mockups, mockup_page, plan_mockups, previews,
    set_mockup_deleted,
};
use crate::actions::plans::find_plan;
use crate::actions::projects::ProjectScope;
use crate::models::{Device, User};
use crate::rules::NoHiddenCharacters;

#[derive(Deserialize)]
pub struct MockupParams {
    slug: SlugParam,
    mockup_ref: String,
}

#[derive(Deserialize)]
pub struct VersionParams {
    slug: SlugParam,
    mockup_ref: String,
    number: i32,
}

#[derive(Deserialize)]
pub struct CommentParams {
    slug: SlugParam,
    mockup_ref: String,
    comment_id: Uuid,
}

#[derive(Deserialize)]
pub struct PlanMockupsParams {
    slug: SlugParam,
    plan_id: Uuid,
}

#[laravel::input]
#[validate(authenticated)]
pub struct MockupChangeInput {
    #[validate(min_length(1), max_length(255), NoHiddenCharacters)]
    name: Option<String>,
    device: Option<Device>,
}

#[derive(Deserialize)]
pub struct EditsBody {
    edits: Vec<PartEdit>,
    from: Option<PartMove>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ApproveInput {
    draft_ids: Option<Vec<Uuid>>,
    dropped_ids: Option<Vec<Uuid>>,
}

#[laravel::query]
pub struct PreviewIds {
    #[default]
    ids: String,
}

// Read as sent: the input middleware would turn an empty text of a part, or of the HTML, into null and trim the rest.
fn exact_body<T: DeserializeOwned>(request: &Request) -> laravel::Result<T> {
    let is_json = request
        .header("content-type")
        .is_some_and(|content_type| content_type.starts_with("application/json"));
    let content = request
        .content()
        .filter(|_| is_json)
        .ok_or_else(|| laravel::abort(400))?;

    serde_json::from_slice(content.as_ref()).map_err(|_| {
        InvalidInput::new()
            .with("body", "This request is not in the expected form.")
            .into()
    })
}

fn new_mockup(request: &Request) -> laravel::Result<NewMockup> {
    exact_body::<NewMockup>(request)?.checked()
}

#[laravel::input]
#[validate(authenticated)]
pub struct DuplicateInput {
    plan_id: Option<Uuid>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewCommentInput {
    #[validate(required)]
    comment_id: Uuid,
    #[validate(max_length(64), NoHiddenCharacters)]
    part_id: Option<String>,
    #[validate(required, min_value(0), max_value(1))]
    x: f64,
    #[validate(required, min_value(0), max_value(1))]
    y: f64,
    #[validate(required, max_length(10000))]
    body: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct CommentInput {
    #[validate(min_length(1), max_length(10000))]
    body: Option<String>,
    is_resolved: Option<bool>,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    scope: ProjectScope,
) -> laravel::Result<Json<Vec<MockupSummary>>> {
    let workspace_id = workspace_id(&SlugParam(slug), user.id).await?;

    Ok(Json(list_mockups(workspace_id, &scope).await?))
}

pub async fn preview_index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Query(query): Query<PreviewIds>,
    scope: ProjectScope,
) -> laravel::Result<Json<Previews>> {
    let workspace_id = workspace_id(&SlugParam(slug), user.id).await?;
    let ids = query.ids.split(',').filter_map(|id| Uuid::parse_str(id).ok()).collect();

    Ok(Json(previews(workspace_id, ids, &scope).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    scope: ProjectScope,
    request: Request,
) -> laravel::Result<Created<MockupView>> {
    let workspace_id = workspace_id(&SlugParam(slug), user.id).await?;

    Ok(Created(
        create_mockup(workspace_id, user.id, None, new_mockup(&request)?, &scope).await?,
    ))
}

pub async fn plan_index(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanMockupsParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<Vec<MockupView>>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let plan = find_plan(workspace_id, params.plan_id, &scope, false).await?;

    Ok(Json(plan_mockups(&plan, &scope).await?))
}

pub async fn plan_store(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanMockupsParams>,
    scope: ProjectScope,
    request: Request,
) -> laravel::Result<Created<MockupView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let input = new_mockup(&request)?;

    Ok(Created(
        create_mockup(workspace_id, user.id, Some(params.plan_id), input, &scope).await?,
    ))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<MockupParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<MockupPage>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let mockup = find_mockup(workspace_id, &params.mockup_ref, &scope, false).await?;

    Ok(Json(mockup_page(mockup, &scope).await?))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<MockupParams>,
    scope: ProjectScope,
    Valid(input): Valid<MockupChangeInput>,
) -> laravel::Result<Json<MockupView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(
        change_mockup(workspace_id, &params.mockup_ref, input.name, input.device, &scope).await?,
    ))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<MockupParams>,
    scope: ProjectScope,
) -> laravel::Result<NoContent> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    set_mockup_deleted(workspace_id, &params.mockup_ref, true, &scope).await?;

    Ok(NoContent)
}

pub async fn restore(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<MockupParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<MockupView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(
        set_mockup_deleted(workspace_id, &params.mockup_ref, false, &scope).await?,
    ))
}

pub async fn edits(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<MockupParams>,
    scope: ProjectScope,
    request: Request,
) -> laravel::Result<Json<Edited>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let input: EditsBody = exact_body(&request)?;

    Ok(Json(
        edit_mockup(workspace_id, &params.mockup_ref, input.edits, input.from, &scope).await?,
    ))
}

pub async fn duplicate(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<MockupParams>,
    scope: ProjectScope,
    Valid(input): Valid<DuplicateInput>,
) -> laravel::Result<Created<MockupView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let copy_as = CopyAs::Duplicate { plan_id: input.plan_id };

    Ok(Created(
        copy_mockup(workspace_id, user.id, &params.mockup_ref, copy_as, &scope).await?,
    ))
}

pub async fn variant(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<MockupParams>,
    scope: ProjectScope,
) -> laravel::Result<Created<MockupView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Created(
        copy_mockup(workspace_id, user.id, &params.mockup_ref, CopyAs::Variant, &scope).await?,
    ))
}

pub async fn use_this(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<MockupParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<Replaced>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(
        use_variant(workspace_id, user.id, &params.mockup_ref, &scope).await?,
    ))
}

pub async fn undo_use(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<MockupParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<Replaced>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(
        undo_use_variant(workspace_id, user.id, &params.mockup_ref, &scope).await?,
    ))
}

pub async fn versions(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<MockupParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<Vec<VersionSummary>>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let mockup = find_mockup(workspace_id, &params.mockup_ref, &scope, false).await?;

    Ok(Json(list_versions(&mockup).await?))
}

pub async fn store_version(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<MockupParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<VersionSummary>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(
        save_version(workspace_id, user.id, &params.mockup_ref, &scope).await?,
    ))
}

pub async fn version(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<VersionParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<VersionView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let mockup = find_mockup(workspace_id, &params.mockup_ref, &scope, false).await?;

    Ok(Json(show_version(&mockup, params.number).await?))
}

pub async fn use_version(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<VersionParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<Replaced>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(
        restore_version(workspace_id, user.id, &params.mockup_ref, params.number, &scope).await?,
    ))
}

// Only a person approves.
pub async fn approve(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<MockupParams>,
    scope: ProjectScope,
    Valid(input): Valid<ApproveInput>,
) -> laravel::Result<Json<MockupView>> {
    let workspace = human_workspace(&user, &params.slug.0).await?;
    let draft_ids = input.draft_ids.unwrap_or_default();
    let dropped_ids = input.dropped_ids.unwrap_or_default();

    Ok(Json(
        approve_mockup(
            workspace.id,
            user.id,
            &params.mockup_ref,
            &draft_ids,
            &dropped_ids,
            &scope,
        )
        .await?,
    ))
}

pub async fn unapprove(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<MockupParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<MockupView>> {
    let workspace = human_workspace(&user, &params.slug.0).await?;

    Ok(Json(unapprove_mockup(workspace.id, &params.mockup_ref, &scope).await?))
}

pub async fn store_comment(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<MockupParams>,
    scope: ProjectScope,
    Valid(input): Valid<NewCommentInput>,
) -> laravel::Result<Json<MockupView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let comment = NewComment {
        comment_id: input.comment_id,
        part_id: input.part_id,
        x: input.x,
        y: input.y,
        body: input.body,
    };

    Ok(Json(
        add_comment(workspace_id, user.id, &params.mockup_ref, comment, &scope).await?,
    ))
}

async fn comment(
    user: &User,
    params: CommentParams,
    change: CommentChange,
    scope: ProjectScope,
) -> laravel::Result<Json<MockupView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(
        change_comment(
            workspace_id,
            user.id,
            &params.mockup_ref,
            params.comment_id,
            change,
            &scope,
        )
        .await?,
    ))
}

pub async fn update_comment(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<CommentParams>,
    scope: ProjectScope,
    Valid(input): Valid<CommentInput>,
) -> laravel::Result<Json<MockupView>> {
    let change = CommentChange::Edit {
        body: input.body,
        is_resolved: input.is_resolved,
    };

    comment(&user, params, change, scope).await
}

pub async fn destroy_comment(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<CommentParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<MockupView>> {
    comment(&user, params, CommentChange::Delete, scope).await
}

pub async fn restore_comment(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<CommentParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<MockupView>> {
    comment(&user, params, CommentChange::Restore, scope).await
}
