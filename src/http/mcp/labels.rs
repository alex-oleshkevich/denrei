use laravel::db;
use laravel::validation::Validate;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::{schemars, tool, tool_router};
use serde::Deserialize;
use serde_json::json;

use super::epics::parse_hue;
use super::{
    Caller, Denrei, ToolResult, clearable, invalid, invalid_cursor, non_empty, not_found, page_limit, parse_id,
    present, project_named, reply,
};
use crate::actions::labels::{
    LabelChange, LabelView, NewLabel, create_label, find_label_or_trashed, restore_label, trash_label, update_label,
};
use crate::actions::projects::ProjectScope;
use crate::actions::relations::contains_pattern;
use crate::models::{Hue, Label};

#[derive(Deserialize, schemars::JsonSchema)]
struct LabelCreateParams {
    /// The label name.
    name: String,
    /// A project key such as ENG; omit for a workspace-wide label.
    project: Option<String>,
    /// The group the label is listed under.
    group: Option<String>,
    description: Option<String>,
    /// red, orange, amber, green, teal, blue, indigo, purple or pink; defaults to indigo.
    hue: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct LabelListParams {
    /// A project key such as ENG; adds that project's labels to the workspace labels.
    project: Option<String>,
    /// Part of a label name.
    query: Option<String>,
    /// `true` adds archived labels.
    archived: Option<bool>,
    /// `include` lists live and trashed labels; `only` lists trashed ones. Omit it for live labels.
    trashed: Option<String>,
    /// Labels per page, at most 100; defaults to 50.
    limit: Option<u64>,
    /// The `next_cursor` of the previous reply.
    cursor: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct LabelIdParams {
    /// The label id from `label_list`.
    label_id: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct LabelUpdateParams {
    /// The label id from `label_list`.
    label_id: String,
    name: Option<String>,
    /// red, orange, amber, green, teal, blue, indigo, purple or pink.
    hue: Option<String>,
    /// The group name, or `none` to clear it.
    group: Option<String>,
    /// The description, or `none` to clear it.
    description: Option<String>,
    /// `true` archives the label; `false` brings it back.
    archived: Option<bool>,
}

fn name_matches(query: &str) -> db::Condition {
    let pattern = contains_pattern(query);

    db::raw!("labels.name ILIKE {pattern}").into()
}

async fn label_in_scope(caller: &Caller, label_id: &str) -> Result<Label, super::ToolError> {
    let label = find_label_or_trashed(caller.workspace_id, parse_id("label_id", label_id)?)
        .await?
        .ok_or_else(not_found)?;
    caller.check(label.project_id)?;

    Ok(label)
}

#[tool_router(router = label_router, vis = "pub(super)")]
impl Denrei {
    #[tool(description = "Create a label, workspace-wide or in one project.")]
    async fn label_create(&self, Parameters(params): Parameters<LabelCreateParams>, caller: Caller) -> ToolResult {
        let project_id = match params.project.as_deref() {
            Some(key) => Some(project_named(&caller, key).await?.id),
            None if caller.projects != ProjectScope::All => {
                return Err(invalid(
                    "project: This connection works in some projects only. Give a project key.",
                ));
            }
            None => None,
        };
        let input = NewLabel {
            name: params.name.trim().to_owned(),
            hue: params.hue.as_deref().map(parse_hue).transpose()?.unwrap_or(Hue::Indigo),
            group_name: non_empty(params.group),
            description: non_empty(params.description),
            project_id,
        };
        input.validate().await?;

        reply(json!({ "label": create_label(caller.workspace_id, input).await?.0 }))
    }

    #[tool(
        description = "List labels, ordered by group and name; pass next_cursor as cursor for the next page. Without project, only workspace labels.",
        annotations(read_only_hint = true)
    )]
    async fn label_list(&self, Parameters(params): Parameters<LabelListParams>, caller: Caller) -> ToolResult {
        let project_id = match params.project.as_deref() {
            Some(key) => Some(project_named(&caller, key).await?.id),
            None => {
                caller.check(None)?;
                None
            }
        };
        let trashed = match params.trashed.as_deref() {
            None => Some(Label::deleted_at.is_null()),
            Some("include") => None,
            Some("only") => Some(Label::deleted_at.is_not_null()),
            Some(_) => return Err(invalid("trashed must be include or only.")),
        };
        let limit = page_limit(params.limit);
        let offset = match params.cursor.as_deref() {
            None => 0,
            Some(text) => text
                .parse::<u64>()
                .ok()
                .filter(|offset| *offset > 0)
                .ok_or_else(invalid_cursor)?,
        };
        let mut found = Label::query()
            .filter(Label::workspace_id.eq(caller.workspace_id))
            .filter(match project_id {
                Some(project_id) => Label::project_id.is_null() | Label::project_id.eq(project_id),
                None => Label::project_id.is_null(),
            })
            .filter(trashed)
            .filter((params.archived != Some(true)).then(|| Label::archived_at.is_null()))
            .filter(params.query.as_deref().map(name_matches))
            .order_by(Label::group_name.asc())
            .order_by(Label::name.asc())
            .order_by(Label::id.asc())
            .limit(limit + 1)
            .offset(offset)
            .get()
            .await?;
        let next_cursor = (found.len() as u64 > limit).then(|| (offset + limit).to_string());
        found.truncate(limit as usize);
        let labels: Vec<LabelView> = found.iter().map(LabelView::from).collect();

        reply(json!({ "labels": labels, "next_cursor": next_cursor }))
    }

    #[tool(description = "Update a label; omitted fields stay as they are.")]
    async fn label_update(&self, Parameters(params): Parameters<LabelUpdateParams>, caller: Caller) -> ToolResult {
        let label = label_in_scope(&caller, &params.label_id).await?;
        let change = LabelChange {
            name: present(non_empty(params.name)),
            hue: present(params.hue.as_deref().map(parse_hue).transpose()?),
            group_name: present(clearable(params.group.as_deref(), |text| {
                non_empty(Some(text.to_owned()))
                    .ok_or_else(|| invalid("group must not be empty. Use none to clear it."))
            })?),
            description: present(clearable(params.description.as_deref(), |text| {
                Ok(text.trim().to_owned())
            })?),
            archived: present(params.archived),
        };
        change.validate().await?;

        reply(json!({ "label": update_label(caller.workspace_id, label.id, &change).await? }))
    }

    #[tool(description = "Move a label to the trash. Issues keep it, hidden, until it is restored.")]
    async fn label_delete(&self, Parameters(params): Parameters<LabelIdParams>, caller: Caller) -> ToolResult {
        let label = label_in_scope(&caller, &params.label_id).await?;

        reply(json!({ "label": trash_label(caller.workspace_id, label.id).await? }))
    }

    #[tool(description = "Restore a label from the trash. It shows again on the same issues.")]
    async fn label_restore(&self, Parameters(params): Parameters<LabelIdParams>, caller: Caller) -> ToolResult {
        let label = label_in_scope(&caller, &params.label_id).await?;

        reply(json!({ "label": restore_label(caller.workspace_id, label.id).await? }))
    }
}
