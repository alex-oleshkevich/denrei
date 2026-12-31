use laravel::db;
use laravel::str::Uuid;
use serde::Serialize;

use crate::actions::agent_sessions::{MICRO_USD_PER_USD, TokenUsage};

#[derive(Serialize)]
pub struct IssueSpend {
    tokens: Option<TokenUsage>,
    cost_usd: Option<f64>,
    is_cost_partial: bool,
}

#[derive(db::FromRow)]
struct SpendTotals {
    input_tokens: i64,
    output_tokens: i64,
    cache_read_tokens: i64,
    cost_micro_usd: Option<i64>,
    has_uncosted_tokens: bool,
}

pub async fn issue_spend(workspace_id: Uuid, issue_id: Uuid) -> laravel::Result<Option<IssueSpend>> {
    // A cancelled turn stores zeros, which are no usage. HAVING gives no row when nothing counts.
    let rows = db::query!(
        "SELECT coalesce(sum(input_tokens), 0)::bigint AS input_tokens,
             coalesce(sum(output_tokens), 0)::bigint AS output_tokens,
             coalesce(sum(cache_read_tokens), 0)::bigint AS cache_read_tokens,
             sum(cost_micro_usd)::bigint AS cost_micro_usd,
             coalesce(bool_or(cost_micro_usd IS NULL), false) AS has_uncosted_tokens
         FROM agent_sessions
         WHERE workspace_id = {workspace_id} AND issue_id = {issue_id}
             AND (coalesce(input_tokens, 0) + coalesce(output_tokens, 0) > 0 OR cost_micro_usd > 0)
         HAVING count(*) > 0"
    )
    .select_as::<SpendTotals>()
    .await?;

    Ok(rows.into_iter().next().map(|totals| {
        let has_tokens = totals.input_tokens > 0 || totals.output_tokens > 0;

        IssueSpend {
            tokens: has_tokens.then_some(TokenUsage {
                input: totals.input_tokens,
                output: totals.output_tokens,
                cached_input: totals.cache_read_tokens,
            }),
            cost_usd: totals.cost_micro_usd.map(|micro| micro as f64 / MICRO_USD_PER_USD),
            is_cost_partial: totals.cost_micro_usd.is_some() && totals.has_uncosted_tokens,
        }
    }))
}
