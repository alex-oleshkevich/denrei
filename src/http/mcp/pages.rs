use laravel::str::Uuid;
use laravel::validation::{Sometimes, Validate};
use rmcp::handler::server::wrapper::Parameters;
use rmcp::model::CallToolResult;
use rmcp::{schemars, tool, tool_router};
use serde::Deserialize;
use serde_json::{Value, json};

use super::{
    Caller, Denrei, ToolError, ToolResult, clearable, invalid, invalid_cursor, not_found, page_limit, parse_id,
    parse_optional_id, present, project_named, reply, resolve_titles,
};
use crate::actions::links::resolve_page_titles;
use crate::actions::pages::{
    NewPage, PageChange, PageTrash, PageWrite, TextEdit, create_page, duplicate_page, find_page, page_children,
    page_summary, restore_page, save_open_page, search_pages_from, trash_page, update_page,
};
use crate::actions::plans::replies::Origin;
use crate::actions::projects::ProjectScope;
use crate::models::Page;

const WIKI: &str = "wiki";
const EDITS_PER_UPDATE: usize = 100;
// A character is at most 6 bytes in JSON, so a full part leaves 11 KiB of an Assistant's result for the other fields.
const BODY_PART_CHARS: usize = 20_000;

async fn home_project_id(caller: &Caller, home: &str) -> Result<Option<Uuid>, ToolError> {
    match home {
        WIKI => {
            caller.check(None).map_err(|_| invalid("Unknown home 'wiki'."))?;

            Ok(None)
        }
        key => Ok(Some(project_named(caller, key).await?.id)),
    }
}

async fn page_in_scope(caller: &Caller, page_id: Uuid) -> Result<Page, ToolError> {
    let page = find_page(caller.workspace_id, page_id).await?.ok_or_else(not_found)?;
    caller.check(page.project_id)?;

    Ok(page)
}

async fn ensure_pages_in_scope(caller: &Caller, page_ids: impl IntoIterator<Item = Uuid>) -> Result<(), ToolError> {
    if caller.projects == ProjectScope::All {
        return Ok(());
    }
    for page_id in page_ids {
        page_in_scope(caller, page_id).await?;
    }

    Ok(())
}

async fn new_page_project_id(
    caller: &Caller,
    home: Option<&str>,
    parent_id: Option<Uuid>,
) -> Result<Option<Uuid>, ToolError> {
    let Some(home) = home else {
        return match parent_id {
            Some(_) => Ok(None),
            None => Err(invalid("Give a home or a parent.")),
        };
    };
    if let (WIKI, Some(parent_id)) = (home, parent_id)
        && find_page(caller.workspace_id, parent_id)
            .await?
            .is_some_and(|parent| parent.project_id.is_some())
    {
        return Err(invalid("parent_id: A subpage stays in its parent's home."));
    }

    home_project_id(caller, home).await
}

async fn page_value(caller: &Caller, page: &Page) -> Result<Value, ToolError> {
    let children = page_children(caller.workspace_id, page.id).await?;

    Ok(json!({
        "page": page_summary(caller.workspace_id, page).await?,
        "body": page.body,
        "full_width": page.full_width,
        "children": children,
    }))
}

async fn page_reply(caller: &Caller, page: &Page) -> ToolResult {
    reply(page_value(caller, page).await?)
}

async fn page_write_reply(caller: &Caller, page: &Page) -> ToolResult {
    if matches!(caller.origin, Origin::Prompt { .. }) {
        return reply(json!({ "page": page_summary(caller.workspace_id, page).await? }));
    }

    page_reply(caller, page).await
}

#[derive(Deserialize, schemars::JsonSchema)]
struct PageSearchParams {
    /// Words from a title or body; empty lists the newest edited pages.
    query: String,
    /// A project key or `wiki`; omit to search every home.
    home: Option<String>,
    /// `include` lists live and trashed pages; `only` lists trashed ones. Omit it for live pages.
    trashed: Option<String>,
    /// At most 100; default 50.
    limit: Option<u64>,
    /// The `next_cursor` of the previous reply.
    cursor: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct PageIdParams {
    /// The page id: the last 36 characters of a page URL.
    page: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct PageGetParams {
    /// The page id: the last 36 characters of a page URL.
    page: String,
    /// The character of the body to start at: the `next_offset` of the previous reply.
    offset: Option<usize>,
    /// The most characters of the body to return, at most 20000.
    limit: Option<usize>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct PageCreateParams {
    /// A project key or `wiki`; omit it when `parent` is given.
    home: Option<String>,
    /// The page id of the parent; the page goes last under it, in its home.
    parent: Option<String>,
    title: String,
    /// Markdown.
    body: Option<String>,
    /// One emoji.
    icon: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct PageUpdateParams {
    /// The page id: the last 36 characters of a page URL.
    page: String,
    /// The version you read; required with `body`.
    base_version: Option<i32>,
    title: Option<String>,
    /// Markdown that replaces the whole body.
    body: Option<String>,
    /// Replacements in the current body, applied in order, instead of `body`. They need no `base_version`.
    edits: Option<Vec<TextEdit>>,
    /// One emoji, or none to clear.
    icon: Option<String>,
    /// Show the page across the whole content area instead of the reading width.
    full_width: Option<bool>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct PageMoveParams {
    /// The page id: the last 36 characters of a page URL.
    page: String,
    /// A project key or `wiki`. Without `parent`, the page becomes top-level there.
    home: Option<String>,
    /// The page id of the new parent in the target home, or `none` for the top level.
    parent: Option<String>,
    /// The page id of the sibling to go after, or `none` to go first. Omit it to go last after a move.
    after: Option<String>,
}

#[tool_router(router = page_router, vis = "pub(super)")]
impl Denrei {
    #[tool(
        description = "Find pages by title or body, newest first when the query is empty.",
        annotations(read_only_hint = true)
    )]
    async fn page_search(&self, Parameters(params): Parameters<PageSearchParams>, caller: Caller) -> ToolResult {
        let home = match params.home.as_deref() {
            Some(home) => Some(home_project_id(&caller, home).await?),
            None => None,
        };
        let trash = match params.trashed.as_deref() {
            None => PageTrash::Live,
            Some("include") => PageTrash::Include,
            Some("only") => PageTrash::Only,
            Some(_) => return Err(invalid("trashed must be include or only.")),
        };
        let limit = page_limit(params.limit) as i64;
        let offset = match params.cursor.as_deref() {
            None => 0,
            Some(text) => text
                .parse::<i64>()
                .ok()
                .filter(|offset| *offset > 0)
                .ok_or_else(invalid_cursor)?,
        };
        let mut found = search_pages_from(
            caller.workspace_id,
            &params.query,
            home,
            &caller.projects,
            trash,
            limit + 1,
            offset,
        )
        .await?;
        let next_cursor = (found.len() as i64 > limit).then(|| (offset + limit).to_string());
        found.truncate(limit as usize);
        let pages: Vec<_> = found
            .into_iter()
            .map(|page| {
                json!({
                    "page_id": page.page_id,
                    "parent_id": page.parent_id,
                    "title": page.title,
                    "home": page.home,
                    "version": page.version,
                    "deleted_at": page.deleted_at,
                })
            })
            .collect();

        reply(json!({ "pages": pages, "next_cursor": next_cursor }))
    }

    #[tool(
        description = "One page with its markdown body, its parent_id and its subpages in order. If a long body is too large for one reply, read it in parts: give limit, then offset from next_offset until it is null. After you read only a part, change the body with edits, never with body.",
        annotations(read_only_hint = true)
    )]
    async fn page_get(&self, Parameters(params): Parameters<PageGetParams>, caller: Caller) -> ToolResult {
        let page = page_in_scope(&caller, parse_id("page", &params.page)?).await?;
        let mut value = page_value(&caller, &page).await?;

        if params.offset.is_some() || params.limit.is_some() {
            let offset = params.offset.unwrap_or_default();
            let limit = params.limit.unwrap_or(BODY_PART_CHARS).clamp(1, BODY_PART_CHARS);
            let body_length = page.body.chars().count();
            let end = offset.saturating_add(limit);
            value["body"] = json!(page.body.chars().skip(offset).take(limit).collect::<String>());
            value["body_length"] = json!(body_length);
            value["next_offset"] = json!((end < body_length).then_some(end));
        }

        reply(value)
    }

    #[tool(description = "Move a page and its subpages to the trash. They stay restorable for 30 days.")]
    async fn page_delete(&self, Parameters(params): Parameters<PageIdParams>, caller: Caller) -> ToolResult {
        let page_id = parse_id("page", &params.page)?;
        ensure_pages_in_scope(&caller, [page_id]).await?;
        trash_page(caller.workspace_id, caller.user_id, page_id).await?;
        let page = page_in_scope(&caller, page_id).await?;

        reply(json!({ "page": page_summary(caller.workspace_id, &page).await? }))
    }

    #[tool(description = "Restore a page from the trash with its subpages and trashed parents.")]
    async fn page_restore(&self, Parameters(params): Parameters<PageIdParams>, caller: Caller) -> ToolResult {
        let page_id = parse_id("page", &params.page)?;
        ensure_pages_in_scope(&caller, [page_id]).await?;
        let page = restore_page(caller.workspace_id, caller.user_id, page_id).await?;

        page_reply(&caller, &page).await
    }

    #[tool(description = "Create a page in a project or the wiki, or under a parent page.")]
    async fn page_create(&self, Parameters(params): Parameters<PageCreateParams>, caller: Caller) -> ToolResult {
        let parent_id = parse_optional_id("parent", params.parent.as_deref())?;
        ensure_pages_in_scope(&caller, parent_id).await?;
        let input = NewPage {
            project_id: new_page_project_id(&caller, params.home.as_deref(), parent_id).await?,
            parent_id,
            title: Some(params.title),
            body: resolve_titles(&caller, "body", params.body).await?,
            icon: params.icon,
        };
        input.validate().await?;

        let page = create_page(caller.workspace_id, caller.user_id, input, false, &caller.projects).await?;

        page_write_reply(&caller, &page).await
    }

    #[tool(
        description = "Copy a page's title, icon, body and width into a new page right after it, named \"<title> (copy)\". Subpages are not copied."
    )]
    async fn page_duplicate(&self, Parameters(params): Parameters<PageIdParams>, caller: Caller) -> ToolResult {
        let page_id = parse_id("page", &params.page)?;
        ensure_pages_in_scope(&caller, [page_id]).await?;

        let page = duplicate_page(caller.workspace_id, caller.user_id, page_id, &caller.projects).await?;

        page_reply(&caller, &page).await
    }

    #[tool(
        description = "Update a page; omitted fields stay as they are. Change the body with edits, which never conflict while people type. Replacing the whole body needs base_version. After you read only a part of a body with page_get, use edits, never body."
    )]
    async fn page_update(&self, Parameters(params): Parameters<PageUpdateParams>, caller: Caller) -> ToolResult {
        let page_id = parse_id("page", &params.page)?;
        ensure_pages_in_scope(&caller, [page_id]).await?;
        if params.body.is_some() && params.edits.is_some() {
            return Err(invalid("edits: Send body or edits, not both."));
        }
        let mut edits = params.edits.unwrap_or_default();
        if edits.len() > EDITS_PER_UPDATE {
            return Err(invalid("edits: Send fewer edits."));
        }
        for edit in &mut edits {
            edit.new_text = resolve_page_titles(caller.workspace_id, &edit.new_text, "edits", &caller.projects).await?;
        }
        let change = PageChange {
            title: present(params.title),
            icon: present(clearable(params.icon.as_deref(), |icon| Ok(icon.to_owned()))?),
            body: present(resolve_titles(&caller, "body", params.body).await?.map(Some)),
            base_version: params.base_version,
            project_id: Sometimes::Missing,
            parent_id: Sometimes::Missing,
            after_page_id: Sometimes::Missing,
            full_width: present(params.full_width),
        };
        change.validate().await?;
        // Edits must meet the text as people see it.
        if !edits.is_empty() {
            save_open_page(caller.workspace_id, page_id).await?;
        }

        match update_page(
            caller.workspace_id,
            caller.user_id,
            page_id,
            change,
            &edits,
            &caller.projects,
        )
        .await?
        {
            PageWrite::Saved(page) => page_write_reply(&caller, &page).await,
            PageWrite::Conflict(page) if matches!(caller.origin, Origin::Prompt { .. }) => {
                Ok(CallToolResult::structured_error(json!({
                    "message": "This page changed. Read it again with page_get before updating it.",
                    "version": page.version,
                })))
            }
            PageWrite::Conflict(page) => Ok(CallToolResult::structured_error(json!({
                "message": format!("This page changed since version {}.", params.base_version.unwrap_or_default()),
                "version": page.version,
                "body": page.body,
            }))),
        }
    }

    #[tool(description = "Move a page to a project or the wiki, under a parent page, or after a sibling.")]
    async fn page_move(&self, Parameters(params): Parameters<PageMoveParams>, caller: Caller) -> ToolResult {
        let page_id = parse_id("page", &params.page)?;
        if params.home.is_none() && params.parent.is_none() && params.after.is_none() {
            return Err(invalid("Give a home, a parent or after."));
        }
        let parent_id = clearable(params.parent.as_deref(), |id| parse_id("parent", id))?;
        let after_page_id = clearable(params.after.as_deref(), |id| parse_id("after", id))?;
        ensure_pages_in_scope(
            &caller,
            [Some(page_id), parent_id.flatten(), after_page_id.flatten()]
                .into_iter()
                .flatten(),
        )
        .await?;
        let project_id = match params.home.as_deref() {
            Some(home) => Sometimes::Present(home_project_id(&caller, home).await?),
            None => Sometimes::Missing,
        };
        let change = PageChange {
            title: Sometimes::Missing,
            icon: Sometimes::Missing,
            body: Sometimes::Missing,
            base_version: None,
            project_id,
            parent_id: present(parent_id),
            after_page_id: present(after_page_id),
            full_width: Sometimes::Missing,
        };

        match update_page(
            caller.workspace_id,
            caller.user_id,
            page_id,
            change,
            &[],
            &caller.projects,
        )
        .await?
        {
            PageWrite::Saved(page) | PageWrite::Conflict(page) => page_reply(&caller, &page).await,
        }
    }
}
