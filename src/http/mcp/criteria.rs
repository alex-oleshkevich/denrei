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
    /// Ids of criteria to delete.
    remove: Option<Vec<String>>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct CriterionMark {
    criterion_id: String,
    status: String,
}

pub(super) async fn new_criteria(texts: Vec<String>) -> Result<Vec<NewCriterion>, ToolError> {
    if texts.len() > CRITERIA_PER_ISSUE {
        return Err(too_many().into());
    }

    let mut criteria = Vec::with_capacity(texts.len());
    for text in texts {
        let criterion = NewCriterion {
            text: text.trim().to_owned(),
            status: None,
            position: None,
        };
        criterion.validate().await?;
        criteria.push(criterion);
    }

    Ok(criteria)
}

#[tool_router(router = criteria_router, vis = "pub(super)")]
impl Denrei {
    #[tool(
        description = "Add, mark or delete an issue's acceptance criteria in one call. Mark sets open, passed or failed."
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
        for id in params.remove.unwrap_or_default() {
            changes.remove.push(parse_id("criterion_id", &id)?);
        }

        let criteria =
            change_criteria(caller.workspace_id, caller.user_id, issue.project_id, issue.id, changes).await?;

        reply(json!({ "criteria": criteria }))
    }
}
