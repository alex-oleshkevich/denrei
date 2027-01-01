use laravel::str::Uuid;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::actions::issues::is_blocked;
use crate::actions::projects::{ProjectScope, find_project};
use crate::models::{AgentSession, Epic, Issue, Release};

pub(crate) const TOOL_NAME: &str = "open_tracker_view";

pub(super) fn tool() -> Value {
    let id = json!({"type":"string","format":"uuid"});
    json!({"type":"function","function":{
        "name": TOOL_NAME,
        "description": "Open a tracker view beside this chat when the person asks to see it. Use IDs from tracker tools. Pass the project's ID and the target ID for an issue, epic, or release. Issues and Kanban support an epic filter, blocked issues, and focusing an issue in the view.",
        "parameters": {
            "type":"object",
            "required":["view","project_id"],
            "additionalProperties":false,
            "properties":{
                "view":{"type":"string","enum":["issue","epic","release","issues","kanban"]},
                "project_id":id,
                "issue_id":id,
                "epic_id":id,
                "release_id":id,
                "blocked":{"type":"boolean","description":"Show only blocked issues when true."},
                "focus_issue_id":id
            }
        }
    }})
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum TrackerView {
    Issue { project_id: Uuid, issue_id: Uuid },
    Epic { project_id: Uuid, epic_id: Uuid },
    Release { project_id: Uuid, release_id: Uuid },
    Issues(IssueFilters),
    Kanban(IssueFilters),
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct IssueFilters {
    project_id: Uuid,
    #[serde(skip_serializing_if = "Option::is_none")]
    epic_id: Option<Uuid>,
    #[serde(skip_serializing_if = "Option::is_none")]
    blocked: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    focus_issue_id: Option<Uuid>,
}

impl TrackerView {
    pub(crate) fn parse(arguments: Value) -> Option<Self> {
        let Value::Object(mut fields) = arguments else {
            return None;
        };
        let kind = fields.remove("view")?;
        if fields.insert("kind".to_owned(), kind).is_some() {
            return None;
        }
        serde_json::from_value(Value::Object(fields)).ok()
    }

    pub(crate) async fn is_available(&self, session: &AgentSession) -> laravel::Result<bool> {
        let (project_id, epic_id) = match *self {
            Self::Issue { project_id, .. } | Self::Release { project_id, .. } => (project_id, None),
            Self::Epic { project_id, epic_id } => (project_id, Some(epic_id)),
            Self::Issues(ref filters) | Self::Kanban(ref filters) => (filters.project_id, filters.epic_id),
        };
        let workspace_id = session.workspace_id;
        let projects = session
            .project_id
            .map_or(ProjectScope::All, |id| ProjectScope::Only(vec![id]));
        if !projects.allows(project_id) || find_project(workspace_id, project_id).await?.is_none() {
            return Ok(false);
        }
        if let Some(epic_id) = epic_id
            && !Epic::query()
                .filter(
                    Epic::workspace_id.eq(workspace_id)
                        & Epic::project_id.eq(project_id)
                        & Epic::id.eq(epic_id)
                        & Epic::deleted_at.is_null(),
                )
                .exists()
                .await?
        {
            return Ok(false);
        }

        match self {
            Self::Issue { issue_id, .. } => issue_exists(workspace_id, project_id, *issue_id, None, None).await,
            Self::Release { release_id, .. } => {
                Release::query()
                    .filter(
                        Release::workspace_id.eq(workspace_id)
                            & Release::project_id.eq(project_id)
                            & Release::id.eq(*release_id)
                            & Release::deleted_at.is_null(),
                    )
                    .exists()
                    .await
            }
            Self::Issues(filters) | Self::Kanban(filters) => {
                let Some(issue_id) = filters.focus_issue_id else {
                    return Ok(true);
                };
                let blocked = (filters.blocked == Some(true)).then(|| is_blocked(&projects));
                issue_exists(workspace_id, project_id, issue_id, epic_id, blocked).await
            }
            Self::Epic { .. } => Ok(true),
        }
    }
}

async fn issue_exists(
    workspace_id: Uuid,
    project_id: Uuid,
    issue_id: Uuid,
    epic_id: Option<Uuid>,
    blocked: Option<laravel::db::Condition>,
) -> laravel::Result<bool> {
    Issue::query()
        .filter(
            Issue::workspace_id.eq(workspace_id)
                & Issue::project_id.eq(project_id)
                & Issue::id.eq(issue_id)
                & Issue::deleted_at.is_null(),
        )
        .filter(epic_id.map(|epic_id| Issue::epic_id.eq(epic_id)))
        .filter(blocked)
        .exists()
        .await
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::TrackerView;

    #[test]
    fn tracker_view_wire_contract() {
        let project_id = "01930000-0000-7000-8000-000000000001";
        let epic_id = "01930000-0000-7000-8000-000000000002";
        let view = TrackerView::parse(json!({
            "view":"kanban", "project_id":project_id, "epic_id":epic_id, "blocked":true
        }))
        .unwrap();
        assert_eq!(
            serde_json::to_value(view).unwrap(),
            json!({"kind":"kanban", "project_id":project_id, "epic_id":epic_id, "blocked":true})
        );
        assert!(
            TrackerView::parse(json!({
                "view":"epic", "project_id":project_id, "epic_id":epic_id, "route":"/issues"
            }))
            .is_none()
        );
    }
}
