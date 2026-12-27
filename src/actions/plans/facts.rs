use laravel::db;
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{Sometimes, invalid};
use serde::Serialize;

use crate::actions::members::lock_workspace;
use crate::actions::plans::{find_plan, save_content};
use crate::actions::projects::ProjectScope;
use crate::models::{FactBody, FactKind, Plan, PlanItem, PlanItemBody, PlanItemKind};
use crate::rules::NoHiddenCharacters;

/// The trashed ones count too, so deleting and adding again stays bounded.
const MAX_FACTS_PER_PLAN: usize = 500;
const MODEL: &str = "plan_facts";

#[laravel::input]
#[validate(authenticated)]
pub struct NewFact {
    #[validate(required)]
    pub plan_item_id: Uuid,
    #[validate(required)]
    pub kind: FactKind,
    #[validate(required, max_length(1000), NoHiddenCharacters)]
    pub text: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct FactChange {
    pub kind: Sometimes<FactKind>,
    #[validate(required, max_length(1000), NoHiddenCharacters)]
    pub text: Sometimes<String>,
    pub is_pinned: Sometimes<bool>,
}

#[derive(Serialize)]
pub struct FactView {
    plan_item_id: Uuid,
    kind: FactKind,
    text: String,
    is_pinned: bool,
    /// Nothing records where a fact came from yet.
    source: Option<()>,
    created_at: Timestamp,
}

async fn fact_rows(plan: &Plan) -> laravel::Result<Vec<PlanItem>> {
    PlanItem::query()
        .filter(
            PlanItem::workspace_id.eq(plan.workspace_id)
                & PlanItem::plan_id.eq(plan.id)
                & PlanItem::kind.eq(PlanItemKind::Fact),
        )
        .order_by(PlanItem::created_at.asc())
        .order_by(PlanItem::id.asc())
        .get()
        .await
}

pub async fn facts_view(plan: &Plan) -> laravel::Result<Vec<FactView>> {
    Ok(fact_rows(plan)
        .await?
        .into_iter()
        .filter(|row| row.deleted_at.is_none())
        .filter_map(|row| {
            let fact = row.body.0.fact?;

            Some(FactView {
                plan_item_id: row.id,
                kind: fact.kind,
                text: fact.text,
                is_pinned: fact.is_pinned,
                source: None,
                created_at: row.created_at,
            })
        })
        .collect())
}

pub async fn add_fact(
    workspace_id: Uuid,
    plan_id: Uuid,
    input: NewFact,
    scope: &ProjectScope,
) -> laravel::Result<Vec<FactView>> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        insert_fact(&plan, &input).await?;
        save_content(tx, &mut plan, MODEL).await?;

        facts_view(&plan).await
    })
    .await
}

/// The write of `add_fact`, for a caller that holds the workspace lock and records the change itself.
pub(super) async fn insert_fact(plan: &Plan, input: &NewFact) -> laravel::Result<()> {
    if fact_rows(plan).await?.len() >= MAX_FACTS_PER_PLAN {
        invalid!(text => "This plan has too many facts.");
    }
    if PlanItem::query()
        .filter(PlanItem::id.eq(input.plan_item_id))
        .exists()
        .await?
    {
        invalid!(plan_item_id => "This id is already used.");
    }
    let fact = FactBody {
        kind: input.kind,
        text: input.text.clone(),
        is_pinned: false,
    };
    create!(PlanItem {
        id: input.plan_item_id,
        workspace_id: plan.workspace_id,
        plan_id: plan.id,
        kind: PlanItemKind::Fact,
        body: db::Json(PlanItemBody {
            fact: Some(fact),
            ..PlanItemBody::default()
        }),
    })
    .await?;

    Ok(())
}

pub async fn change_fact(
    workspace_id: Uuid,
    plan_id: Uuid,
    item_id: Uuid,
    change: FactChange,
    scope: &ProjectScope,
) -> laravel::Result<Vec<FactView>> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        update_fact(&plan, item_id, &change).await?;
        save_content(tx, &mut plan, MODEL).await?;

        facts_view(&plan).await
    })
    .await
}

/// The write of `change_fact`, for a caller that holds the workspace lock and records the change itself.
pub(super) async fn update_fact(plan: &Plan, item_id: Uuid, change: &FactChange) -> laravel::Result<()> {
    let mut row = fact_rows(plan)
        .await?
        .into_iter()
        .find(|row| row.id == item_id && row.deleted_at.is_none())
        .ok_or_else(|| laravel::abort(404))?;
    let mut body = row.body.clone();
    if let Some(fact) = &mut body.0.fact {
        fact.kind = change.kind.present().copied().unwrap_or(fact.kind);
        if let Some(text) = change.text.present() {
            fact.text = text.clone();
        }
        fact.is_pinned = change.is_pinned.present().copied().unwrap_or(fact.is_pinned);
    }
    update!(row { body }).await?;

    Ok(())
}

/// Deletes softly, or brings back what was deleted.
pub async fn set_fact_deleted(
    workspace_id: Uuid,
    plan_id: Uuid,
    item_id: Uuid,
    is_deleted: bool,
    scope: &ProjectScope,
) -> laravel::Result<Vec<FactView>> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        if set_fact_trashed(&plan, item_id, is_deleted).await? {
            save_content(tx, &mut plan, MODEL).await?;
        }

        facts_view(&plan).await
    })
    .await
}

/// Whether it changed anything.
pub(super) async fn set_fact_trashed(plan: &Plan, item_id: Uuid, is_deleted: bool) -> laravel::Result<bool> {
    let mut row = fact_rows(plan)
        .await?
        .into_iter()
        .find(|row| row.id == item_id)
        .ok_or_else(|| laravel::abort(404))?;
    if row.deleted_at.is_some() == is_deleted {
        return Ok(false);
    }
    let deleted_at: Option<Timestamp> = is_deleted.then(|| laravel::now().into());
    update!(row { deleted_at }).await?;

    Ok(true)
}
