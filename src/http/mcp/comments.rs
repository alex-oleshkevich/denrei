use laravel::db::Condition;
use laravel::str::Uuid;
use laravel::validation::Validate;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::{schemars, tool, tool_router};
use serde::Deserialize;
use serde_json::json;

use super::epics::epic_in_scope;
use super::{
    Caller, Denrei, ToolError, ToolResult, invalid, issue_keyed, not_found, page_limit, parse_id, parse_optional_id,
    reply, split_page,
};
use crate::actions::comments::{
    NewComment, author_may_change_trash, comment_view, comment_views, create_comment, edit_comment,
    set_comment_deleted_at,
};
use crate::actions::epic_comments::{
    EpicCommentView, NewEpicComment, create_epic_comment, edit_epic_comment, set_epic_comment_deleted_at,
};
use crate::actions::links::resolve_page_titles;
use crate::models::{Comment, Epic, EpicComment, Issue};

#[derive(Deserialize, schemars::JsonSchema)]
struct CommentCreateParams {
    /// The issue key, such as ENG-12. Give this or epic_id.
    key: Option<String>,
    /// An epic id from project_get. Give this or key.
    epic_id: Option<String>,
    /// Markdown, 1 to 100000 characters.
    body: String,
    /// The id of the top-level issue comment to reply to. Epic comments have no replies.
    parent_comment_id: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct CommentListParams {
    /// The issue key, such as ENG-12. Give this or epic_id.
    key: Option<String>,
    /// An epic id from project_get. Give this or key.
    epic_id: Option<String>,
    /// `include` lists live and trashed comments; `only` lists trashed ones. Omit it for live comments.
    trashed: Option<String>,
    /// At most 100; default 50.
    limit: Option<u64>,
    /// The `next_cursor` of the previous reply.
    cursor: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct CommentUpdateParams {
    /// A comment id.
    comment_id: String,
    /// Markdown, 1 to 100000 characters.
    body: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct CommentIdParams {
    /// A comment id.
    comment_id: String,
}

enum Target {
    Issue(Issue),
    Epic(Epic),
}

enum Found {
    Issue(Comment),
    Epic(EpicComment),
}

impl Found {
    fn author_id(&self) -> Uuid {
        match self {
            Found::Issue(comment) => comment.author_id,
            Found::Epic(comment) => comment.author_id,
        }
    }

    fn id(&self) -> Uuid {
        match self {
            Found::Issue(comment) => comment.id,
            Found::Epic(comment) => comment.id,
        }
    }

    fn deleted_by(&self) -> Option<Uuid> {
        match self {
            Found::Issue(comment) => comment.deleted_by,
            Found::Epic(comment) => comment.deleted_by,
        }
    }

    fn is_trashed(&self) -> bool {
        match self {
            Found::Issue(comment) => comment.deleted_at.is_some(),
            Found::Epic(comment) => comment.deleted_at.is_some(),
        }
    }
}

async fn target(caller: &Caller, key: Option<&str>, epic_id: Option<&str>) -> Result<Target, ToolError> {
    match (key, epic_id) {
        (Some(key), None) => Ok(Target::Issue(issue_keyed(caller, key).await?)),
        (None, Some(epic_id)) => Ok(Target::Epic(epic_in_scope(caller, epic_id).await?)),
        _ => Err(invalid("Give a key or an epic_id.")),
    }
}

async fn found(caller: &Caller, comment_id: &str) -> Result<Found, ToolError> {
    let comment_id = parse_id("comment_id", comment_id)?;
    if let Some(comment) =
        Comment::first_where(Comment::workspace_id.eq(caller.workspace_id) & Comment::id.eq(comment_id)).await?
    {
        let issue = Issue::first_where(Issue::id.eq(comment.issue_id) & Issue::deleted_at.is_null())
            .await?
            .ok_or_else(not_found)?;
        caller.check(Some(issue.project_id))?;

        return Ok(Found::Issue(comment));
    }
    let comment =
        EpicComment::first_where(EpicComment::workspace_id.eq(caller.workspace_id) & EpicComment::id.eq(comment_id))
            .await?
            .ok_or_else(not_found)?;
    let epic = Epic::first_where(Epic::id.eq(comment.epic_id) & Epic::deleted_at.is_null())
        .await?
        .ok_or_else(not_found)?;
    caller.check(Some(epic.project_id))?;

    Ok(Found::Epic(comment))
}

async fn ensure_author_or_manager(caller: &Caller, comment: &Found) -> Result<(), ToolError> {
    if author_may_change_trash(comment.author_id(), comment.deleted_by(), caller.user_id) {
        return Ok(());
    }

    caller.ensure_manager().await
}

fn trashed_filter(
    trashed: Option<&str>,
    is_null: Condition,
    is_not_null: Condition,
) -> Result<Option<Condition>, ToolError> {
    match trashed {
        None => Ok(Some(is_null)),
        Some("include") => Ok(None),
        Some("only") => Ok(Some(is_not_null)),
        Some(_) => Err(invalid("trashed must be include or only.")),
    }
}

#[tool_router(router = comment_router, vis = "pub(super)")]
impl Denrei {
    #[tool(description = "Comment on an issue (key) or an epic (epic_id).")]
    async fn comment_create(&self, Parameters(params): Parameters<CommentCreateParams>, caller: Caller) -> ToolResult {
        let body = resolve_page_titles(caller.workspace_id, &params.body, "body", &caller.projects).await?;
        let parent_id = parse_optional_id("parent_comment_id", params.parent_comment_id.as_deref())?;

        match target(&caller, params.key.as_deref(), params.epic_id.as_deref()).await? {
            Target::Issue(issue) => {
                let input = NewComment {
                    body,
                    parent_id,
                    file_ids: None,
                };
                input.validate().await?;
                let comment = create_comment(
                    caller.workspace_id,
                    caller.user_id,
                    issue.project_id,
                    issue.id,
                    input,
                    &caller.projects,
                )
                .await?;

                reply(json!({ "comment": comment }))
            }
            Target::Epic(epic) => {
                if parent_id.is_some() {
                    return Err(invalid("Epic comments have no replies."));
                }
                let input = NewEpicComment { body };
                input.validate().await?;
                let comment =
                    create_epic_comment(caller.workspace_id, caller.user_id, epic.project_id, epic.id, input).await?;

                reply(json!({ "comment": comment }))
            }
        }
    }

    #[tool(
        description = "List the comments of an issue or an epic, oldest first; pass next_cursor as cursor for the next page.",
        annotations(read_only_hint = true)
    )]
    async fn comment_list(&self, Parameters(params): Parameters<CommentListParams>, caller: Caller) -> ToolResult {
        let limit = page_limit(params.limit);
        let trashed = params.trashed.as_deref();

        match target(&caller, params.key.as_deref(), params.epic_id.as_deref()).await? {
            Target::Issue(issue) => {
                let deleted = trashed_filter(
                    trashed,
                    Comment::deleted_at.is_null(),
                    Comment::deleted_at.is_not_null(),
                )?;
                let page = Comment::query()
                    .filter(Comment::workspace_id.eq(caller.workspace_id) & Comment::issue_id.eq(issue.id))
                    .filter(deleted)
                    .order_by(Comment::created_at.asc())
                    .order_by(Comment::id.asc())
                    .cursor_paginate(limit)
                    .cursor(&params.cursor)
                    .await?;
                let (comments, next_cursor) = split_page(page, params.cursor.as_deref())?;

                reply(json!({ "comments": comment_views(&comments).await?, "next_cursor": next_cursor }))
            }
            Target::Epic(epic) => {
                let deleted = trashed_filter(
                    trashed,
                    EpicComment::deleted_at.is_null(),
                    EpicComment::deleted_at.is_not_null(),
                )?;
                let page = EpicComment::query()
                    .filter(EpicComment::workspace_id.eq(caller.workspace_id) & EpicComment::epic_id.eq(epic.id))
                    .filter(deleted)
                    .order_by(EpicComment::created_at.asc())
                    .order_by(EpicComment::id.asc())
                    .cursor_paginate(limit)
                    .cursor(&params.cursor)
                    .await?;
                let (comments, next_cursor) = split_page(page, params.cursor.as_deref())?;
                let comments: Vec<EpicCommentView> = comments.into_iter().map(EpicCommentView::from).collect();

                reply(json!({ "comments": comments, "next_cursor": next_cursor }))
            }
        }
    }

    #[tool(description = "Edit the body of your own comment.")]
    async fn comment_update(&self, Parameters(params): Parameters<CommentUpdateParams>, caller: Caller) -> ToolResult {
        let comment = found(&caller, &params.comment_id).await?;
        if comment.author_id() != caller.user_id {
            return Err(invalid("Only the author can edit this comment."));
        }
        if comment.is_trashed() {
            return Err(not_found());
        }
        let body = resolve_page_titles(caller.workspace_id, &params.body, "body", &caller.projects).await?;

        match comment {
            Found::Issue(comment) => {
                let view = edit_comment(caller.workspace_id, comment.id, &body, &caller.projects).await?;

                reply(json!({ "comment": view }))
            }
            Found::Epic(comment) => {
                let view = edit_epic_comment(caller.workspace_id, comment.id, &body).await?;

                reply(json!({ "comment": view }))
            }
        }
    }

    #[tool(description = "Move a comment and its replies to the trash. The author or a workspace manager may do it.")]
    async fn comment_delete(&self, Parameters(params): Parameters<CommentIdParams>, caller: Caller) -> ToolResult {
        let comment = found(&caller, &params.comment_id).await?;
        ensure_author_or_manager(&caller, &comment).await?;
        match &comment {
            Found::Issue(_) => {
                set_comment_deleted_at(
                    caller.workspace_id,
                    comment.id(),
                    Some(laravel::now().into()),
                    Some(caller.user_id),
                )
                .await?
            }
            Found::Epic(_) => {
                set_epic_comment_deleted_at(
                    caller.workspace_id,
                    comment.id(),
                    Some(laravel::now().into()),
                    Some(caller.user_id),
                )
                .await?
            }
        }

        reply(json!({ "deleted": comment.id() }))
    }

    #[tool(
        description = "Restore a comment and the replies trashed with it. The author or a workspace manager may do it."
    )]
    async fn comment_restore(&self, Parameters(params): Parameters<CommentIdParams>, caller: Caller) -> ToolResult {
        let comment = found(&caller, &params.comment_id).await?;
        ensure_author_or_manager(&caller, &comment).await?;
        match &comment {
            Found::Issue(_) => set_comment_deleted_at(caller.workspace_id, comment.id(), None, None).await?,
            Found::Epic(_) => set_epic_comment_deleted_at(caller.workspace_id, comment.id(), None, None).await?,
        }

        match comment {
            Found::Issue(comment) => reply(json!({ "comment": comment_view(comment).await? })),
            Found::Epic(comment) => reply(json!({ "comment": EpicCommentView::from(comment) })),
        }
    }
}
