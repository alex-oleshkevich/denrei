use laravel::db::{self, col};
use laravel::str::Uuid;

use crate::actions::files::restore_named_files;
use crate::actions::members::lock_workspace;
use crate::actions::plans::{find_plan, save_content};
use crate::actions::projects::ProjectScope;
use crate::models::Plan;

#[laravel::input]
#[validate(authenticated)]
pub struct ScratchpadInput {
    #[validate(max_length(100000))]
    pub text: Option<String>,
    /// The text the person started from.
    #[validate(max_length(100000))]
    pub base: Option<String>,
}

// Not a field of `Plan`: the list of plans must not load up to 100,000 characters for each one.
pub async fn read_scratchpad(plan: &Plan) -> laravel::Result<String> {
    Ok(db::table("plans")
        .filter(col("id").eq(plan.id))
        .pluck::<String>("scratchpad")
        .await?
        .pop()
        .unwrap_or_default())
}

pub async fn write_scratchpad(
    workspace_id: Uuid,
    user_id: Uuid,
    plan_id: Uuid,
    input: ScratchpadInput,
    scope: &ProjectScope,
) -> laravel::Result<()> {
    let text = input.text.unwrap_or_default();
    let base = input.base.unwrap_or_default();

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        let current = read_scratchpad(&plan).await?;
        if current == text {
            return Ok(());
        }
        if current != base {
            return Err(laravel::abort_with(
                409,
                "Someone else changed these notes. Reload the page, then restore your text.",
            ));
        }
        restore_named_files(workspace_id, user_id, &text).await?;
        db::query!(tx, "UPDATE plans SET scratchpad = {text} WHERE id = {plan_id}")
            .statement()
            .await?;
        save_content(tx, &mut plan, "plan_scratchpads").await?;

        Ok(())
    })
    .await
}
