use laravel::db;
use laravel::str::Uuid;
use laravel::validation::InvalidInput;
use serde_json::Value;

use super::merge::{is_same_content, without_reply};
use super::{Rows, UndoneReply};
use crate::actions::mockups::store_parts;
use crate::models::{Mockup, Parts, PlanChanges};

fn is_rooted(parts: &Parts, part_id: &str) -> bool {
    let mut current = part_id;
    for _ in 0..parts.len() {
        let Some(part) = parts.get(current) else {
            return false;
        };
        let Some(parent) = &part.place.parent else {
            return true;
        };
        current = parent;
    }

    false
}

/// Keeps what a part of a person sits in, so the rest of the screen can still go back.
fn mended(mut parts: Parts, now: &Parts, is_kept: &mut bool) -> Parts {
    loop {
        let homeless: Vec<(String, String)> = parts
            .iter()
            .filter_map(|(part_id, part)| {
                let parent_id = part.place.parent.as_ref().filter(|id| !parts.contains_key(*id))?;

                Some((part_id.clone(), parent_id.clone()))
            })
            .collect();
        *is_kept |= !homeless.is_empty();
        for (part_id, parent_id) in &homeless {
            if let Some(parent) = now.get(parent_id) {
                parts.insert(parent_id.clone(), parent.clone());
            } else if let (Some(part), Some(current)) = (parts.get_mut(part_id), now.get(part_id)) {
                part.place = current.place.clone();
            } else {
                parts.remove(part_id);
            }
        }
        if !homeless.is_empty() {
            continue;
        }

        // Parts that sit in each other after the merge go back to where they are now.
        let circling: Vec<String> = parts
            .keys()
            .filter(|part_id| !is_rooted(&parts, part_id))
            .cloned()
            .collect();
        if circling.is_empty() {
            return parts;
        }
        *is_kept = true;
        for part_id in circling {
            if let (Some(part), Some(current)) = (parts.get_mut(&part_id), now.get(&part_id)) {
                part.place = current.place.clone();
            }
        }
    }
}

async fn is_used(workspace_id: Uuid, component_id: Uuid) -> laravel::Result<bool> {
    let kind = format!("own:{component_id}");

    Ok(db::query!(
        "SELECT EXISTS ( \
             SELECT 1 FROM mockups m CROSS JOIN jsonb_each(m.parts) part \
             WHERE m.workspace_id = {workspace_id} AND m.deleted_at IS NULL AND m.id <> {component_id} \
               AND part.value->>'type' = {kind})"
    )
    .scalar::<bool>()
    .await?
    .unwrap_or_default())
}

/// Takes back what the reply did to the content of one screen or component.
async fn take_back_parts(
    mockup_id: Uuid,
    now: &Value,
    before: &Value,
    after: &Value,
    reply: &mut UndoneReply,
) -> laravel::Result<()> {
    let mut is_kept = false;
    let restored = without_reply(now, before, after, &mut is_kept);
    let parts_of = |mockup: &Value| serde_json::from_value::<Parts>(mockup["parts"].clone());
    if let (Ok(restored), Ok(current)) = (parts_of(&restored), parts_of(now)) {
        let parts = mended(restored, &current, &mut is_kept);
        if parts != current {
            let mut mockup = Mockup::find_or_fail(mockup_id).await?;
            match store_parts(&mut mockup, parts).await {
                Err(error) if error.downcast_ref::<InvalidInput>().is_some() => is_kept = true,
                result => result?,
            }
        }
    }
    if is_kept {
        reply.keep(now);
    }

    Ok(())
}

/// The screens and components of the reply. `now` holds only those that the plan may touch.
pub(super) async fn take_back_screens(
    workspace_id: Uuid,
    now: &Rows,
    changes: &PlanChanges,
    reply: &mut UndoneReply,
) -> laravel::Result<()> {
    let mut steps: Vec<(Uuid, &Value, &(Value, Value))> = changes
        .rows
        .iter()
        .filter_map(|(key, step)| {
            let mockup_id = key.strip_prefix("screen:")?.parse().ok()?;

            Some((mockup_id, now.get(key).unwrap_or(&Value::Null), step))
        })
        .collect();
    // A component goes after everything that used it, the newest first.
    let is_component = |mockup: &Value| mockup["kind"] == "component";
    steps.sort_by(|(_, one, _), (_, other, _)| {
        is_component(one)
            .cmp(&is_component(other))
            .then_with(|| other["created_at"].as_str().cmp(&one["created_at"].as_str()))
    });

    for (mockup_id, now, (before, after)) in steps {
        if now.is_null() {
            if !before.is_null() {
                reply.keep(after);
            }
        } else if !before.is_null() {
            take_back_parts(mockup_id, now, before, after, reply).await?;
        } else if now["deleted_at"].is_null() {
            let is_kept =
                !is_same_content(now, after) || (is_component(now) && is_used(workspace_id, mockup_id).await?);
            if is_kept {
                reply.keep(now);
                continue;
            }
            db::query!("UPDATE mockups SET deleted_at = now(), updated_at = now() WHERE id = {mockup_id}")
                .statement()
                .await?;
        }
    }

    Ok(())
}
