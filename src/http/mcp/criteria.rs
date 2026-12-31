use std::collections::HashSet;

use laravel::str::Uuid;
use laravel::validation::Validate;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::{schemars, tool, tool_router};
use serde::Deserialize;
use serde_json::json;

use super::{Caller, Denrei, ToolError, ToolResult, invalid, issue_keyed, parse_enum, parse_id, reply};
use crate::actions::criteria::{
    CRITERIA_PER_ISSUE, CriteriaChanges, CriterionChange, NewCriterion, change_criteria, too_many,
};

#[derive(Deserialize, schemars::JsonSchema)]
struct CriteriaUpdateParams {
    /// The issue key, such as ENG-12.
    key: String,
    /// Criteria to add at the end, in order.
    add: Option<Vec<String>>,
    /// Status changes, each `{criterion_id, status, evidence_comment_id?}`; status is `open`, `passed` or `failed`.
    /// Evidence goes with `passed`: the comment of this issue that says what was run and seen.
    mark: Option<Vec<CriterionMark>>,
    /// Text changes, each `{criterion_id, text}`; the status stays.
    edit: Option<Vec<CriterionEdit>>,
    /// Ids of criteria to delete.
    remove: Option<Vec<String>>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct CriterionMark {
    criterion_id: String,
    status: String,
    evidence_comment_id: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct CriterionEdit {
    criterion_id: String,
    text: String,
}

async fn new_criterion(text: String) -> Result<NewCriterion, ToolError> {
    let criterion = NewCriterion {
        text: text.trim().to_owned(),
        status: None,
        position: None,
        evidence_comment_id: None,
    };
    criterion.validate().await?;

    Ok(criterion)
}

pub(super) async fn new_criteria(texts: Vec<String>) -> Result<Vec<NewCriterion>, ToolError> {
    if texts.len() > CRITERIA_PER_ISSUE {
        return Err(too_many().into());
    }

    let mut criteria = Vec::with_capacity(texts.len());
    for text in texts {
        criteria.push(new_criterion(text).await?);
    }

    Ok(criteria)
}

fn ensure_listed_once(field: &str, ids: &[Uuid]) -> Result<(), ToolError> {
    if ids.len() > CRITERIA_PER_ISSUE {
        return Err(invalid(format!("{field} can have at most {CRITERIA_PER_ISSUE} items.")));
    }
    let unique: HashSet<&Uuid> = ids.iter().collect();
    if unique.len() != ids.len() {
        return Err(invalid(format!("{field} lists a criterion_id more than once.")));
    }

    Ok(())
}

#[tool_router(router = criteria_router, vis = "pub(super)")]
impl Denrei {
    #[tool(
        description = "Add, edit, mark or delete an issue's acceptance criteria in one call. Edit changes the text and keeps the status. Mark sets open, passed or failed. With passed, evidence_comment_id is the comment that says what was run and seen: write it with comment_create first; one comment can prove several criteria. A new one replaces the old."
    )]
    async fn criteria_update(
        &self,
        Parameters(params): Parameters<CriteriaUpdateParams>,
        caller: Caller,
    ) -> ToolResult {
        let issue = issue_keyed(&caller, &params.key).await?;
        let marks = params.mark.unwrap_or_default();
        let edits = params.edit.unwrap_or_default();
        let removed = params.remove.unwrap_or_default();
        let mark_ids = marks
            .iter()
            .map(|mark| parse_id("criterion_id", &mark.criterion_id))
            .collect::<Result<Vec<_>, _>>()?;
        let edit_ids = edits
            .iter()
            .map(|edit| parse_id("criterion_id", &edit.criterion_id))
            .collect::<Result<Vec<_>, _>>()?;
        let remove_ids = removed
            .iter()
            .map(|id| parse_id("criterion_id", id))
            .collect::<Result<Vec<_>, _>>()?;
        ensure_listed_once("mark", &mark_ids)?;
        ensure_listed_once("edit", &edit_ids)?;
        ensure_listed_once("remove", &remove_ids)?;
        if mark_ids.iter().chain(&edit_ids).any(|id| remove_ids.contains(id)) {
            return Err(invalid("criterion_id is both changed and removed in this call."));
        }

        let mut changes = CriteriaChanges {
            add: new_criteria(params.add.unwrap_or_default()).await?,
            remove: remove_ids,
            ..Default::default()
        };
        for (mark, id) in marks.into_iter().zip(mark_ids) {
            let status = parse_enum(&mark.status, "status must be open, passed or failed.")?;
            let change = CriterionChange {
                evidence_comment_id: mark
                    .evidence_comment_id
                    .map(|id| parse_id("evidence_comment_id", &id))
                    .transpose()?,
                ..CriterionChange::mark(status)
            };
            change.validate().await?;
            changes.change.push((id, change));
        }
        for (edit, id) in edits.into_iter().zip(edit_ids) {
            changes
                .change
                .push((id, CriterionChange::edit(new_criterion(edit.text).await?.text)));
        }

        let criteria =
            change_criteria(caller.workspace_id, caller.user_id, issue.project_id, issue.id, changes).await?;

        reply(json!({ "criteria": criteria }))
    }
}
