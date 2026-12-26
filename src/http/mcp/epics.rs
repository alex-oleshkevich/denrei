use laravel::db;
use laravel::str::Uuid;
use laravel::validation::{Sometimes, Validate};
use rmcp::handler::server::wrapper::Parameters;
use rmcp::{schemars, tool, tool_router};
use serde::Deserialize;
use serde_json::json;

use super::apps::parse_date;
use super::{
    Caller, Denrei, ToolError, ToolResult, clearable, invalid, not_found, page_limit, parse_enum, parse_id,
    parse_member, present, project_named, reply, resolve_titles, split_page,
};
use crate::actions::epics::{
    EpicChange, NewEpic, create_epic, epic_view, epic_views, set_epic_deleted_at, update_epic,
};
use crate::actions::issues::issue_summaries;
use crate::actions::pages::{attach_epic_page, detach_epic_page, epic_pages};
use crate::actions::relations::contains_pattern;
use crate::models::{Epic, Hue, Issue};

const EPIC_ISSUE_LIMIT: u64 = 100;

pub(super) fn parse_hue(text: &str) -> Result<Hue, ToolError> {
    parse_enum(
        &text.to_lowercase(),
        "hue must be one of red, orange, amber, green, teal, blue, indigo, purple, pink.",
    )
}

pub(super) async fn epic_in_scope(caller: &Caller, epic_id: &str) -> Result<Epic, ToolError> {
    Some(epic_in_scope_any(caller, epic_id).await?)
        .filter(|epic| epic.deleted_at.is_none())
        .ok_or_else(not_found)
}

async fn epic_in_scope_any(caller: &Caller, epic_id: &str) -> Result<Epic, ToolError> {
    let epic_id = parse_id("epic_id", epic_id)?;
    let epic = Epic::first_where(Epic::workspace_id.eq(caller.workspace_id) & Epic::id.eq(epic_id))
        .await?
        .ok_or_else(not_found)?;
    caller.check(Some(epic.project_id))?;

    Ok(epic)
}

async fn epic_reply(caller: &Caller, epic_id: Uuid) -> ToolResult {
    let epic = epic_view(caller.workspace_id, epic_id).await?.ok_or_else(not_found)?;

    reply(json!({ "epic": epic }))
}

#[derive(Deserialize, schemars::JsonSchema)]
struct EpicIdParams {
    /// An epic id from project_get.
    epic_id: String,
}

async fn epic_pages_reply(caller: &Caller, epic_id: Uuid) -> ToolResult {
    reply(json!({ "pages": epic_pages(caller.workspace_id, epic_id, &caller.projects).await? }))
}

#[derive(Deserialize, schemars::JsonSchema)]
struct EpicPageParams {
    /// An epic id from project_get.
    epic_id: String,
    /// A page id: the last 36 characters of a page URL.
    page: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct EpicListParams {
    /// A project key.
    project: String,
    /// Matches the title; at most 200 characters are used.
    query: Option<String>,
    /// A member id, `me` or `none`.
    lead: Option<String>,
    /// `include` lists live and trashed epics; `only` lists trashed ones. Omit it for live epics.
    trashed: Option<String>,
    /// How many epics to return; default 50, at most 50.
    limit: Option<u64>,
    /// The `next_cursor` of the previous reply.
    cursor: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct EpicCreateParams {
    /// A project key.
    project: String,
    title: String,
    /// Markdown.
    description: Option<String>,
    /// A member id, or `me`.
    lead: Option<String>,
    /// YYYY-MM-DD.
    start_date: Option<String>,
    /// YYYY-MM-DD.
    target_date: Option<String>,
    /// red, orange, amber, green, teal, blue, indigo, purple or pink; default indigo.
    hue: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct EpicUpdateParams {
    /// An epic id from project_get.
    epic_id: String,
    title: Option<String>,
    /// Markdown.
    description: Option<String>,
    /// A member id, `me` or `none`.
    lead: Option<String>,
    /// YYYY-MM-DD or `none`.
    start_date: Option<String>,
    /// YYYY-MM-DD or `none`.
    target_date: Option<String>,
    /// A color name.
    hue: Option<String>,
}

#[tool_router(router = epic_router, vis = "pub(super)")]
impl Denrei {
    #[tool(
        description = "One epic with its progress, its 100 newest issues and attached pages; use issue_list with epic for more.",
        annotations(read_only_hint = true)
    )]
    async fn epic_get(&self, Parameters(params): Parameters<EpicIdParams>, caller: Caller) -> ToolResult {
        let epic = epic_in_scope(&caller, &params.epic_id).await?;
        let issues = Issue::query()
            .filter(
                Issue::workspace_id.eq(caller.workspace_id) & Issue::epic_id.eq(epic.id) & Issue::deleted_at.is_null(),
            )
            .order_by(Issue::updated_at.desc())
            .order_by(Issue::id.desc())
            .limit(EPIC_ISSUE_LIMIT)
            .get()
            .await?;
        let view = epic_view(caller.workspace_id, epic.id).await?.ok_or_else(not_found)?;

        reply(json!({
            "epic": view,
            "issues": issue_summaries(&issues).await?,
            "pages": epic_pages(caller.workspace_id, epic.id, &caller.projects).await?,
        }))
    }

    #[tool(
        description = "List a project's epics, most recently updated first; pass next_cursor as cursor for the next page.",
        annotations(read_only_hint = true)
    )]
    async fn epic_list(&self, Parameters(params): Parameters<EpicListParams>, caller: Caller) -> ToolResult {
        let project = project_named(&caller, &params.project).await?;
        let lead = parse_member(&caller, "lead", params.lead.as_deref())?;
        let trashed = match params.trashed.as_deref() {
            None => Some(Epic::deleted_at.is_null()),
            Some("include") => None,
            Some("only") => Some(Epic::deleted_at.is_not_null()),
            Some(_) => return Err(invalid("trashed must be include or only.")),
        };
        let pattern = params.query.as_deref().map(contains_pattern);
        let page = Epic::query()
            .filter(Epic::workspace_id.eq(caller.workspace_id) & Epic::project_id.eq(project.id))
            .filter(trashed)
            .filter(lead.map(|lead| match lead {
                Some(id) => Epic::lead_id.eq(id),
                None => Epic::lead_id.is_null(),
            }))
            .filter(pattern.map(|pattern| db::Condition::from(db::raw!("epics.title ILIKE {pattern}"))))
            .order_by(Epic::updated_at.desc())
            .order_by(Epic::id.desc())
            .cursor_paginate(page_limit(params.limit))
            .cursor(&params.cursor)
            .await?;
        let (epics, next_cursor) = split_page(page, params.cursor.as_deref())?;
        let epic_ids: Vec<Uuid> = epics.iter().map(|epic| epic.id).collect();

        reply(json!({ "epics": epic_views(caller.workspace_id, &epic_ids).await?, "next_cursor": next_cursor }))
    }

    #[tool(description = "Create an epic in a project.")]
    async fn epic_create(&self, Parameters(params): Parameters<EpicCreateParams>, caller: Caller) -> ToolResult {
        let project = project_named(&caller, &params.project).await?;
        let input = NewEpic {
            title: params.title,
            description: resolve_titles(&caller, "description", params.description).await?,
            lead_id: parse_member(&caller, "lead", params.lead.as_deref())?.flatten(),
            start_date: params
                .start_date
                .as_deref()
                .map(|date| parse_date("start_date", date))
                .transpose()?,
            target_date: params
                .target_date
                .as_deref()
                .map(|date| parse_date("target_date", date))
                .transpose()?,
            hue: params.hue.as_deref().map(parse_hue).transpose()?.unwrap_or(Hue::Indigo),
        };
        input.validate().await?;

        let epic = create_epic(caller.workspace_id, caller.user_id, project.id, input).await?;

        reply(json!({ "epic": epic }))
    }

    #[tool(description = "Update an epic; omitted fields stay as they are.")]
    async fn epic_update(&self, Parameters(params): Parameters<EpicUpdateParams>, caller: Caller) -> ToolResult {
        let epic = epic_in_scope(&caller, &params.epic_id).await?;
        let change = EpicChange {
            title: params.title.map_or(Sometimes::Missing, Sometimes::Present),
            description: present(
                resolve_titles(&caller, "description", params.description)
                    .await?
                    .map(Some),
            ),
            lead_id: present(parse_member(&caller, "lead", params.lead.as_deref())?),
            start_date: present(clearable(params.start_date.as_deref(), |date| {
                parse_date("start_date", date)
            })?),
            target_date: present(clearable(params.target_date.as_deref(), |date| {
                parse_date("target_date", date)
            })?),
            hue: params
                .hue
                .as_deref()
                .map(parse_hue)
                .transpose()?
                .map_or(Sometimes::Missing, Sometimes::Present),
        };
        change.validate().await?;

        update_epic(caller.workspace_id, caller.user_id, epic.project_id, epic.id, change).await?;

        epic_reply(&caller, epic.id).await
    }

    #[tool(description = "Attach a page to an epic's Pages section; attaching twice changes nothing.")]
    async fn epic_page_add(&self, Parameters(params): Parameters<EpicPageParams>, caller: Caller) -> ToolResult {
        let epic = epic_in_scope(&caller, &params.epic_id).await?;
        let page_id = parse_id("page", &params.page)?;

        attach_epic_page(
            caller.workspace_id,
            caller.user_id,
            epic.project_id,
            epic.id,
            page_id,
            &caller.projects,
        )
        .await?;

        epic_pages_reply(&caller, epic.id).await
    }

    #[tool(description = "Detach a page from an epic's Pages section; the page itself stays.")]
    async fn epic_page_remove(&self, Parameters(params): Parameters<EpicPageParams>, caller: Caller) -> ToolResult {
        let epic = epic_in_scope(&caller, &params.epic_id).await?;
        let page_id = parse_id("page", &params.page)?;

        detach_epic_page(
            caller.workspace_id,
            caller.user_id,
            epic.project_id,
            epic.id,
            page_id,
            &caller.projects,
        )
        .await?;

        epic_pages_reply(&caller, epic.id).await
    }

    #[tool(description = "Move an epic to the trash. Its issues keep it and it stays restorable for 30 days.")]
    async fn epic_delete(&self, Parameters(params): Parameters<EpicIdParams>, caller: Caller) -> ToolResult {
        let epic = epic_in_scope_any(&caller, &params.epic_id).await?;
        let epic = set_epic_deleted_at(
            caller.workspace_id,
            caller.user_id,
            epic.project_id,
            epic.id,
            Some(laravel::now().into()),
        )
        .await?;

        reply(json!({ "epic": epic }))
    }

    #[tool(description = "Restore an epic from the trash with its issues.")]
    async fn epic_restore(&self, Parameters(params): Parameters<EpicIdParams>, caller: Caller) -> ToolResult {
        let epic = epic_in_scope_any(&caller, &params.epic_id).await?;
        let epic = set_epic_deleted_at(caller.workspace_id, caller.user_id, epic.project_id, epic.id, None).await?;

        reply(json!({ "epic": epic }))
    }
}
