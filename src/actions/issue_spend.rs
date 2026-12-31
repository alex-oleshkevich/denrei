use laravel::db::{self, Condition};
use laravel::str::Uuid;
use serde::Serialize;

use crate::actions::agent_sessions::{MICRO_USD_PER_USD, TokenUsage};
use crate::models::{AgentSession, Issue};

#[derive(Serialize)]
pub struct IssueSpend {
    issue_id: Uuid,
    tokens: Option<TokenUsage>,
    cost_usd: Option<f64>,
    is_cost_partial: bool,
}

#[derive(db::FromRow)]
struct SpendTotals {
    issue_id: Uuid,
    input_tokens: i64,
    output_tokens: i64,
    cache_read_tokens: i64,
    cost_micro_usd: Option<i64>,
    has_uncosted_tokens: bool,
}

impl From<SpendTotals> for IssueSpend {
    fn from(totals: SpendTotals) -> Self {
        let has_tokens = totals.input_tokens > 0 || totals.output_tokens > 0;

        Self {
            issue_id: totals.issue_id,
            tokens: has_tokens.then_some(TokenUsage {
                input: totals.input_tokens,
                output: totals.output_tokens,
                cached_input: totals.cache_read_tokens,
            }),
            cost_usd: totals.cost_micro_usd.map(|micro| micro as f64 / MICRO_USD_PER_USD),
            is_cost_partial: totals.cost_micro_usd.is_some() && totals.has_uncosted_tokens,
        }
    }
}

pub async fn issue_spend(workspace_id: Uuid, issue_id: Uuid) -> laravel::Result<Option<IssueSpend>> {
    Ok(spend_of(workspace_id, AgentSession::issue_id.eq(issue_id)).await?.pop())
}

// Trashed issues stay in: a restore sends no session change, so the open list must already have theirs.
pub async fn project_spend(workspace_id: Uuid, project_id: Uuid, issue_limit: u64) -> laravel::Result<Vec<IssueSpend>> {
    let issue_ids = db::table("issues")
        .select(["id"])
        .filter(Issue::workspace_id.eq(workspace_id) & Issue::project_id.eq(project_id))
        .order_by(db::raw!("deleted_at IS NOT NULL"))
        .order_by(Issue::number.desc())
        .limit(issue_limit);

    spend_of(workspace_id, AgentSession::issue_id.is_in(issue_ids)).await
}

async fn spend_of(workspace_id: Uuid, issues: Condition) -> laravel::Result<Vec<IssueSpend>> {
    let totals: Vec<SpendTotals> = db::table("agent_sessions")
        .select(["issue_id"])
        .add_select([
            db::raw!("coalesce(sum(input_tokens), 0)::bigint").alias("input_tokens"),
            db::raw!("coalesce(sum(output_tokens), 0)::bigint").alias("output_tokens"),
            db::raw!("coalesce(sum(cache_read_tokens), 0)::bigint").alias("cache_read_tokens"),
            db::raw!("sum(cost_micro_usd)::bigint").alias("cost_micro_usd"),
            db::raw!("bool_or(cost_micro_usd IS NULL)").alias("has_uncosted_tokens"),
        ])
        .filter(AgentSession::workspace_id.eq(workspace_id) & issues)
        // A cancelled turn stores zeros, which are no usage.
        .filter(db::raw!(
            "(coalesce(input_tokens, 0) + coalesce(output_tokens, 0) > 0 OR cost_micro_usd > 0)"
        ))
        .group_by(["issue_id"])
        .get()
        .await?;

    Ok(totals.into_iter().map(IssueSpend::from).collect())
}
