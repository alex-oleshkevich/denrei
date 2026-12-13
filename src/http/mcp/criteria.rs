use laravel::validation::Validate;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::{schemars, tool, tool_router};
use serde::Deserialize;
use serde_json::json;

use super::{Caller, Denrei, ToolError, ToolResult, issue_keyed, parse_enum, parse_id, reply};
use crate::actions::criteria::{
    CRITERIA_PER_ISSUE, CriteriaChanges, CriterionChange, NewCriterion, change_criteria, too_many,
};

#[derive(Deserialize, schemars::JsonSchema)]
struct CriteriaUpdateParams {
    /// The issue key, such as ENG-12.
    key: String,
    /// Criteria to add at the end, in order.
    add: Option<Vec<String>>,
    /// Status changes, each `{criterion_id, status}`; status is `open`, `passed` or `failed`.
    mark: Option<Vec<CriterionMark>>,
    /// Text changes, each `{criterion_id, text}`; the status stays.
    edit: Option<Vec<CriterionEdit>>,
    /// Ids of criteria to delete.
    remove: Option<Vec<String>>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct CriterionMark {
    criterion_id: String,
    status: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct CriterionEdit {
    criterion_id: String,
    text: String,
}

async fn new_criterion(text: String) -> Result<NewCriterion, ToolError> {
    let criterion = NewCriterion {
        text: text.trim().to_owned(),
        status: None,
        position: None,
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

#[tool_router(router = criteria_router, vis = "pub(super)")]
impl Denrei {
    #[tool(
        description = "Add, edit, mark or delete an issue's acceptance criteria in one call. Edit changes the text and keeps the status. Mark sets open, passed or failed."
    )]
    async fn criteria_update(
        &self,
        Parameters(params): Parameters<CriteriaUpdateParams>,
        caller: Caller,
    ) -> ToolResult {
        let issue = issue_keyed(&caller, &params.key).await?;
        let mut changes = CriteriaChanges {
            add: new_criteria(params.add.unwrap_or_default()).await?,
            ..Default::default()
        };
        for mark in params.mark.unwrap_or_default() {
            let status = parse_enum(&mark.status, "status must be open, passed or failed.")?;
            changes.change.push((
                parse_id("criterion_id", &mark.criterion_id)?,
                CriterionChange::mark(status),
            ));
        }
        for edit in params.edit.unwrap_or_default() {
            changes.change.push((
                parse_id("criterion_id", &edit.criterion_id)?,
                CriterionChange::edit(new_criterion(edit.text).await?.text),
            ));
        }
        for id in params.remove.unwrap_or_default() {
            changes.remove.push(parse_id("criterion_id", &id)?);
        }

        let criteria =
            change_criteria(caller.workspace_id, caller.user_id, issue.project_id, issue.id, changes).await?;

        reply(json!({ "criteria": criteria }))
    }
}
