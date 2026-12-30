use std::collections::{HashMap, HashSet};

use laravel::db::Json;
use laravel::model::create;
use laravel::str::Uuid;

use super::parts::own_id;
use super::{shortened, used_component_ids};
use crate::models::{Device, Mockup, MockupKind, Parts};
use crate::sync::{Action, Change};

/// A component as it must look in the project that gets it.
pub struct Definition {
    pub mockup_id: Uuid,
    pub name: String,
    pub device: Option<Device>,
    pub parts: Option<Parts>,
    pub html: Option<String>,
    pub source_path: Option<String>,
    pub created_by: Uuid,
}

/// Which component of the project stands for which definition.
#[derive(Default)]
pub struct Carried {
    pub ids: HashMap<Uuid, Uuid>,
    /// For the components that had to be made.
    pub changes: Vec<Change>,
}

impl Carried {
    pub fn remap(&self, parts: &mut Parts) {
        for part in parts.values_mut() {
            if let Some(id) = own_id(&part.kind).and_then(|id| self.ids.get(&id)) {
                part.kind = format!("own:{id}");
            }
        }
    }
}

/// The components of `project_id` that the screens use, also through other components, as they are now.
pub async fn definitions_of(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    screens: &[&Parts],
) -> laravel::Result<Vec<Definition>> {
    let ids = used_component_ids(workspace_id, project_id, screens).await?;
    let in_project = match project_id {
        Some(project_id) => Mockup::project_id.eq(project_id),
        None => Mockup::project_id.is_null(),
    };
    let components = Mockup::query()
        .filter(
            Mockup::workspace_id.eq(workspace_id)
                & Mockup::kind.eq(MockupKind::Component)
                & Mockup::deleted_at.is_null()
                & Mockup::id.is_in(ids)
                & in_project,
        )
        .get()
        .await?;

    Ok(components
        .into_iter()
        .map(|component| Definition {
            mockup_id: component.id,
            name: component.name,
            device: component.device,
            parts: component.parts.map(|parts| parts.0),
            html: component.html,
            source_path: component.source_path,
            created_by: component.created_by,
        })
        .collect())
}

/// What a definition uses comes before it, so it can point at the new ids.
fn visit(id: Uuid, pending: &HashMap<Uuid, Definition>, seen: &mut HashSet<Uuid>, order: &mut Vec<Uuid>) {
    let Some(definition) = pending.get(&id) else {
        return;
    };
    if !seen.insert(id) {
        return;
    }
    for part in definition.parts.iter().flat_map(Parts::values) {
        if let Some(used) = own_id(&part.kind) {
            visit(used, pending, seen, order);
        }
    }
    order.push(id);
}

/// Makes every definition usable in the project: a component there that already looks the same, or a new one, with a
/// number added to a name that something else holds. Components that other screens use are never changed.
pub async fn carry(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    definitions: Vec<Definition>,
) -> laravel::Result<Carried> {
    let mut carried = Carried::default();
    if definitions.is_empty() {
        return Ok(carried);
    }
    let in_project = match project_id {
        Some(project_id) => Mockup::project_id.eq(project_id),
        None => Mockup::project_id.is_null(),
    };
    // The trashed ones too: they keep their names.
    let mut present = Mockup::query()
        .filter(Mockup::workspace_id.eq(workspace_id) & Mockup::kind.eq(MockupKind::Component) & in_project)
        .get()
        .await?;

    let mut pending: HashMap<Uuid, Definition> = definitions
        .into_iter()
        .map(|definition| (definition.mockup_id, definition))
        .collect();
    let (mut seen, mut order) = (HashSet::new(), Vec::new());
    for id in pending.keys() {
        visit(*id, &pending, &mut seen, &mut order);
    }

    for id in order {
        let Some(mut definition) = pending.remove(&id) else {
            continue;
        };
        if let Some(parts) = &mut definition.parts {
            carried.remap(parts);
        }
        let is_same = |component: &Mockup| {
            component.deleted_at.is_none()
                && component.parts.as_ref().map(|parts| &parts.0) == definition.parts.as_ref()
                && component.html == definition.html
        };
        if present.iter().any(|component| component.id == id && is_same(component)) {
            continue;
        }

        let (mut name, mut number) = (definition.name.clone(), 1);
        let found = loop {
            match present.iter().find(|component| component.name == name) {
                Some(holder) if is_same(holder) => break Some(holder.id),
                Some(_) => {
                    number += 1;
                    name = shortened(&definition.name, &format!(" {number}"));
                }
                None => break None,
            }
        };
        let component_id = match found {
            Some(component_id) => component_id,
            None => {
                let component = create!(Mockup {
                    workspace_id,
                    project_id,
                    kind: MockupKind::Component,
                    name,
                    device: definition.device,
                    parts: definition.parts.clone().map(Json),
                    html: definition.html.clone(),
                    source_path: definition.source_path.clone(),
                    created_by: definition.created_by,
                })
                .await?;
                let component_id = component.id;
                carried.changes.push(Change {
                    model: "mockups",
                    id: component_id,
                    action: Action::Insert,
                });
                present.push(component);
                component_id
            }
        };
        carried.ids.insert(id, component_id);
    }

    Ok(carried)
}
