use laravel::str::Uuid;
use laravel::validation::{Sometimes, Validate};
use rmcp::handler::server::wrapper::Parameters;
use rmcp::model::CallToolResult;
use rmcp::{schemars, tool, tool_router};
use serde::Deserialize;
use serde_json::json;

use super::{
    Caller, Denrei, ToolError, ToolResult, clearable, not_found, parse_id, present, project_named, reply,
    resolve_titles,
};
use crate::actions::pages::{
    NewPage, PageChange, PageWrite, create_page, find_page, page_summary, search_pages, update_page,
};
use crate::models::Page;

const WIKI: &str = "wiki";

async fn home_project_id(caller: &Caller, home: &str) -> Result<Option<Uuid>, ToolError> {
    match home {
        WIKI => Ok(None),
        key => Ok(Some(project_named(caller, key).await?.id)),
    }
}

async fn page_in_workspace(caller: &Caller, page: &str) -> Result<Page, ToolError> {
    let page_id = parse_id("page", page)?;

    find_page(caller.workspace_id, page_id).await?.ok_or_else(not_found)
}

async fn page_reply(caller: &Caller, page: &Page) -> ToolResult {
    reply(json!({ "page": page_summary(caller.workspace_id, page).await?, "body": page.body }))
}

#[derive(Deserialize, schemars::JsonSchema)]
struct PageSearchParams {
    /// Words from a title or body; empty lists the newest edited pages.
    query: String,
    /// A project key or `wiki`; omit to search every home.
    home: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct PageIdParams {
    /// The page id: the last 36 characters of a page URL.
    page: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct PageCreateParams {
    /// A project key or `wiki`.
    home: String,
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
    /// Markdown.
    body: Option<String>,
    /// One emoji, or none to clear.
    icon: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct PageMoveParams {
    /// The page id: the last 36 characters of a page URL.
    page: String,
    /// A project key or `wiki`.
    home: String,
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
        let pages: Vec<_> = search_pages(caller.workspace_id, &params.query, home)
            .await?
            .into_iter()
            .map(|page| json!({ "page_id": page.page_id, "title": page.title, "home": page.home, "version": page.version }))
            .collect();

        reply(json!({ "pages": pages }))
    }

    #[tool(description = "One page with its markdown body.", annotations(read_only_hint = true))]
    async fn page_get(&self, Parameters(params): Parameters<PageIdParams>, caller: Caller) -> ToolResult {
        let page = page_in_workspace(&caller, &params.page).await?;

        page_reply(&caller, &page).await
    }

    #[tool(description = "Create a page in a project or the wiki.")]
    async fn page_create(&self, Parameters(params): Parameters<PageCreateParams>, caller: Caller) -> ToolResult {
        let input = NewPage {
            project_id: home_project_id(&caller, &params.home).await?,
            parent_id: None,
            title: Some(params.title),
            body: resolve_titles(&caller, "body", params.body).await?,
            icon: params.icon,
        };
        input.validate().await?;

        let page = create_page(caller.workspace_id, caller.user_id, input, false).await?;

        page_reply(&caller, &page).await
    }

    #[tool(description = "Update a page; omitted fields stay as they are. Changing the body needs base_version.")]
    async fn page_update(&self, Parameters(params): Parameters<PageUpdateParams>, caller: Caller) -> ToolResult {
        let page_id = parse_id("page", &params.page)?;
        let change = PageChange {
            title: present(params.title),
            icon: present(clearable(params.icon.as_deref(), |icon| Ok(icon.to_owned()))?),
            body: present(resolve_titles(&caller, "body", params.body).await?),
            base_version: params.base_version,
            project_id: Sometimes::Missing,
            parent_id: Sometimes::Missing,
            after_page_id: Sometimes::Missing,
        };
        change.validate().await?;

        match update_page(caller.workspace_id, caller.user_id, page_id, change).await? {
            PageWrite::Saved(page) => page_reply(&caller, &page).await,
            PageWrite::Conflict(page) => Ok(CallToolResult::structured_error(json!({
                "message": format!("This page changed since version {}.", params.base_version.unwrap_or_default()),
                "version": page.version,
                "body": page.body,
            }))),
        }
    }

    #[tool(description = "Move a page to a project or the wiki.")]
    async fn page_move(&self, Parameters(params): Parameters<PageMoveParams>, caller: Caller) -> ToolResult {
        let page_id = parse_id("page", &params.page)?;
        let change = PageChange {
            title: Sometimes::Missing,
            icon: Sometimes::Missing,
            body: Sometimes::Missing,
            base_version: None,
            project_id: Sometimes::Present(home_project_id(&caller, &params.home).await?),
            parent_id: Sometimes::Missing,
            after_page_id: Sometimes::Missing,
        };

        match update_page(caller.workspace_id, caller.user_id, page_id, change).await? {
            PageWrite::Saved(page) | PageWrite::Conflict(page) => page_reply(&caller, &page).await,
        }
    }
}
