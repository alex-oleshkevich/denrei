//! What ties a screen to work: the draft issues that must match it, and the issues built from it.

use laravel::db::{self, Json, Transaction};
use laravel::model::update;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::invalid;
use serde::{Deserialize, Serialize};

use super::{KEY_PREFIX, open_plan_ids};
use crate::actions::criteria::{CRITERIA_PER_ISSUE, CriteriaChanges, CriterionChange, change_criteria};
use crate::actions::projects::ProjectScope;
use crate::models::{Mockup, PlanItem, PlanItemKind};
use crate::sync::{Action, Change};

/// Records which screens an issue is built from. Create calls it in its transaction.
pub async fn link_issue_mockups(
    tx: &mut Transaction<'_>,
    workspace_id: Uuid,
    issue_id: Uuid,
    mockup_ids: &[Uuid],
) -> laravel::Result<()> {
    if mockup_ids.is_empty() {
        return Ok(());
    }
    let ids = mockup_ids.iter().map(Uuid::to_string).collect::<Vec<_>>().join(",");
    let created_at: Timestamp = laravel::now().into();
    db::query!(
        tx,
        "INSERT INTO issue_mockups (issue_id, mockup_id, workspace_id, created_at) \
         SELECT {issue_id}, id, workspace_id, {created_at} FROM mockups \
         WHERE workspace_id = {workspace_id} AND kind = 'screen' AND id = ANY(string_to_array({ids}, ',')::uuid[]) \
         ON CONFLICT DO NOTHING"
    )
    .statement()
    .await?;

    Ok(())
}

#[derive(Serialize)]
pub struct IssueMockup {
    mockup_id: Uuid,
    key: String,
    name: String,
    is_approved: bool,
}

/// The screens of one issue, only those that the scope may open.
pub async fn issue_mockups(
    workspace_id: Uuid,
    issue_id: Uuid,
    scope: &ProjectScope,
) -> laravel::Result<Vec<IssueMockup>> {
    let rows = db::query!(
        "SELECT m.id, m.number, m.name, m.project_id, m.plan_id, \
             EXISTS (SELECT 1 FROM mockup_versions v WHERE v.mockup_id = m.id AND v.approved_at IS NOT NULL) \
         FROM issue_mockups l JOIN mockups m ON m.id = l.mockup_id AND m.workspace_id = l.workspace_id \
         WHERE l.workspace_id = {workspace_id} AND l.issue_id = {issue_id} \
             AND m.deleted_at IS NULL AND m.number IS NOT NULL \
         ORDER BY m.number"
    )
    .select_as::<(Uuid, i32, String, Option<Uuid>, Option<Uuid>, bool)>()
    .await?;
    let plan_ids = rows.iter().filter_map(|row| row.4).collect();
    let open = open_plan_ids(workspace_id, plan_ids, scope).await?;

    Ok(rows
        .into_iter()
        .filter(|(_, _, _, project_id, plan_id, _)| {
            scope.allows_home(*project_id) && plan_id.is_none_or(|plan_id| open.contains(&plan_id))
        })
        .map(|(mockup_id, number, name, _, _, is_approved)| IssueMockup {
            mockup_id,
            key: format!("{KEY_PREFIX}{number}"),
            name,
            is_approved,
        })
        .collect())
}

#[derive(Serialize)]
struct MockupIssueStatus {
    name: String,
    category: String,
}

#[derive(Serialize)]
pub struct MockupIssue {
    key: String,
    title: String,
    status: MockupIssueStatus,
}

/// The live issues of one screen, only those that the scope may open.
pub(super) async fn issues_of(mockup: &Mockup, scope: &ProjectScope) -> laravel::Result<Vec<MockupIssue>> {
    let (workspace_id, mockup_id) = (mockup.workspace_id, mockup.id);
    let rows = db::query!(
        "SELECT i.project_id, p.key, i.number, i.title, s.name, s.category \
         FROM issue_mockups l JOIN issues i ON i.id = l.issue_id AND i.workspace_id = l.workspace_id \
         JOIN projects p ON p.id = i.project_id JOIN statuses s ON s.id = i.status_id \
         WHERE l.workspace_id = {workspace_id} AND l.mockup_id = {mockup_id} AND i.deleted_at IS NULL \
         ORDER BY p.key, i.number"
    )
    .select_as::<(Uuid, String, i32, String, String, String)>()
    .await?;

    Ok(rows
        .into_iter()
        .filter(|(project_id, ..)| scope.allows(*project_id))
        .map(|(_, project_key, number, title, name, category)| MockupIssue {
            key: format!("{project_key}-{number}"),
            title,
            status: MockupIssueStatus { name, category },
        })
        .collect())
}

fn criterion_of(number: i32) -> String {
    format!("Matches mockup {KEY_PREFIX}{number}")
}

/// Writes an approval into the draft issues of the plan: the `chosen` ones get the criterion that names the screen,
/// and the `dropped` ones lose it; without `dropped` every other one does. Returns what open tabs load again.
pub(super) async fn name_in_drafts(
    mockup: &Mockup,
    chosen: &[Uuid],
    dropped: Option<&[Uuid]>,
) -> laravel::Result<Vec<Change>> {
    let (Some(plan_id), Some(number)) = (mockup.plan_id, mockup.number) else {
        if !chosen.is_empty() {
            invalid!(draft_ids => "This mockup is not in a plan.");
        }
        return Ok(Vec::new());
    };
    let criterion = criterion_of(number);
    let drafts = PlanItem::query()
        .filter(
            PlanItem::workspace_id.eq(mockup.workspace_id)
                & PlanItem::plan_id.eq(plan_id)
                & PlanItem::kind.eq(PlanItemKind::Draft)
                & PlanItem::deleted_at.is_null()
                & PlanItem::issue_id.is_null(),
        )
        .get()
        .await?;
    if !chosen.iter().all(|id| drafts.iter().any(|draft| draft.id == *id)) {
        invalid!(draft_ids => "A chosen issue is no longer a draft of this plan.");
    }

    let mut changes = Vec::new();
    for mut draft in drafts {
        let mut body = draft.body.0.clone();
        let is_named = body.criteria.contains(&criterion);
        let is_linked = body.mockup_ids.contains(&mockup.id);
        if chosen.contains(&draft.id) {
            if is_named && is_linked {
                continue;
            }
            if !is_named {
                if body.criteria.len() >= CRITERIA_PER_ISSUE {
                    invalid!(draft_ids => format!(
                        "“{}” already has {CRITERIA_PER_ISSUE} criteria. Remove one, then approve again.",
                        body.title
                    ));
                }
                body.criteria.push(criterion.clone());
            }
            if !is_linked {
                body.mockup_ids.push(mockup.id);
            }
        } else if (is_named || is_linked) && dropped.is_none_or(|ids| ids.contains(&draft.id)) {
            body.criteria.retain(|text| *text != criterion);
            body.mockup_ids.retain(|id| *id != mockup.id);
        } else {
            continue;
        }
        update!(draft { body: Json(body) }).await?;
        changes = vec![Change {
            model: "plans",
            id: plan_id,
            action: Action::Update,
        }];
    }

    Ok(changes)
}

/// What `hand_over` changed, so that Undo changes back exactly that.
#[derive(Default, Serialize, Deserialize)]
pub(super) struct Handed {
    drafts: Vec<Uuid>,
    linked: Vec<Uuid>,
    /// Criteria, as an issue can also name the first screen itself.
    renamed: Vec<Uuid>,
}

/// The drafts of a plan that are not issues yet, the removed ones too.
async fn uncreated_drafts(workspace_id: Uuid, plan_id: Uuid) -> laravel::Result<Vec<PlanItem>> {
    PlanItem::query()
        .filter(
            PlanItem::workspace_id.eq(workspace_id)
                & PlanItem::plan_id.eq(plan_id)
                & PlanItem::kind.eq(PlanItemKind::Draft)
                & PlanItem::issue_id.is_null(),
        )
        .get()
        .await
}

/// Rewrites the criteria that name a screen, where they still are exactly the generated text. `ids` name issues, or
/// single criteria. Returns the criteria.
async fn rename_criteria(
    workspace_id: Uuid,
    user_id: Uuid,
    ids: &[Uuid],
    from: &str,
    to: &str,
    scope: &ProjectScope,
) -> laravel::Result<Vec<Uuid>> {
    let ids = ids.iter().map(Uuid::to_string).collect::<Vec<_>>().join(",");
    let rows = db::query!(
        "SELECT i.project_id, i.id, c.id FROM issues i \
         JOIN acceptance_criteria c ON c.issue_id = i.id AND c.workspace_id = i.workspace_id \
         WHERE i.workspace_id = {workspace_id} AND ARRAY[i.id, c.id] && string_to_array({ids}, ',')::uuid[] \
           AND i.deleted_at IS NULL AND c.text = {from}"
    )
    .select_as::<(Uuid, Uuid, Uuid)>()
    .await?;

    let mut renamed = Vec::new();
    for (project_id, issue_id, criterion_id) in rows {
        if !scope.allows(project_id) {
            continue;
        }
        let changes = CriteriaChanges {
            change: vec![(criterion_id, CriterionChange::edit(to.to_owned()))],
            ..CriteriaChanges::default()
        };
        change_criteria(workspace_id, user_id, project_id, issue_id, changes).await?;
        renamed.push(criterion_id);
    }

    Ok(renamed)
}

/// Gives what names or links `variant` to `first`, which took its design over. The links of the variant stay: a
/// trashed screen is listed nowhere, and Undo brings it back with them.
pub(super) async fn hand_over(
    user_id: Uuid,
    variant: &Mockup,
    first: &Mockup,
    scope: &ProjectScope,
) -> laravel::Result<(Handed, Vec<Change>)> {
    let mut handed = Handed::default();
    let mut changes = Vec::new();
    // A component has no number, and nothing names it.
    let (Some(variant_number), Some(first_number)) = (variant.number, first.number) else {
        return Ok((handed, changes));
    };
    let (old, new) = (criterion_of(variant_number), criterion_of(first_number));
    let (workspace_id, variant_id, first_id) = (first.workspace_id, variant.id, first.id);

    if let Some(plan_id) = variant.plan_id {
        for mut draft in uncreated_drafts(workspace_id, plan_id).await? {
            let mut body = draft.body.0.clone();
            if !body.criteria.contains(&old) && !body.mockup_ids.contains(&variant_id) {
                continue;
            }
            // A draft that names both keeps the one criterion, also after Undo.
            if body.criteria.contains(&new) || body.mockup_ids.contains(&first_id) {
                body.criteria.retain(|text| *text != old);
            } else {
                for text in body.criteria.iter_mut().filter(|text| **text == old) {
                    text.clone_from(&new);
                }
                handed.drafts.push(draft.id);
            }
            if !body.mockup_ids.contains(&first_id) {
                body.mockup_ids.push(first_id);
            }
            update!(draft { body: Json(body) }).await?;
            changes = vec![Change {
                model: "plans",
                id: plan_id,
                action: Action::Update,
            }];
        }
    }

    handed.linked = db::query!(
        "INSERT INTO issue_mockups (issue_id, mockup_id, workspace_id, created_at) \
         SELECT issue_id, {first_id}, workspace_id, created_at FROM issue_mockups \
         WHERE workspace_id = {workspace_id} AND mockup_id = {variant_id} \
         ON CONFLICT DO NOTHING RETURNING issue_id"
    )
    .select_as::<(Uuid,)>()
    .await?
    .into_iter()
    .map(|(issue_id,)| issue_id)
    .collect();
    let issue_ids: Vec<Uuid> = db::query!(
        "SELECT issue_id FROM issue_mockups WHERE workspace_id = {workspace_id} AND mockup_id = {variant_id}"
    )
    .select_as::<(Uuid,)>()
    .await?
    .into_iter()
    .map(|(issue_id,)| issue_id)
    .collect();
    handed.renamed = rename_criteria(workspace_id, user_id, &issue_ids, &old, &new, scope).await?;

    Ok((handed, changes))
}

/// Undo of `hand_over`.
pub(super) async fn take_back(
    user_id: Uuid,
    variant: &Mockup,
    first: &Mockup,
    handed: &Handed,
    scope: &ProjectScope,
) -> laravel::Result<Vec<Change>> {
    let mut changes = Vec::new();
    let (Some(variant_number), Some(first_number)) = (variant.number, first.number) else {
        return Ok(changes);
    };
    let (old, new) = (criterion_of(variant_number), criterion_of(first_number));
    let (workspace_id, first_id) = (first.workspace_id, first.id);

    if let Some(plan_id) = variant.plan_id {
        let drafts = uncreated_drafts(workspace_id, plan_id).await?;
        for mut draft in drafts.into_iter().filter(|draft| handed.drafts.contains(&draft.id)) {
            let mut body = draft.body.0.clone();
            for text in body.criteria.iter_mut().filter(|text| **text == new) {
                text.clone_from(&old);
            }
            body.mockup_ids.retain(|id| *id != first_id);
            update!(draft { body: Json(body) }).await?;
            changes = vec![Change {
                model: "plans",
                id: plan_id,
                action: Action::Update,
            }];
        }
    }

    let linked = handed.linked.iter().map(Uuid::to_string).collect::<Vec<_>>().join(",");
    db::query!(
        "DELETE FROM issue_mockups WHERE workspace_id = {workspace_id} AND mockup_id = {first_id} \
         AND issue_id = ANY(string_to_array({linked}, ',')::uuid[])"
    )
    .statement()
    .await?;
    rename_criteria(workspace_id, user_id, &handed.renamed, &new, &old, scope).await?;

    Ok(changes)
}
