use std::collections::{BTreeMap, HashMap, HashSet};

use laravel::str::Uuid;
use serde::Deserialize;

use crate::models::{Part, PartPlace, PartValue, Parts};

pub const MAX_EDITS: usize = 300;
const MAX_PARTS: usize = 2000;
// Code that walks the parts of a screen calls itself once for each level.
const MAX_DEPTH: usize = 64;
const UUID_CHARS: usize = 36;
const MAX_PART_ID_CHARS: usize = 64;
const NEW_PART_ID_CHARS: usize = 8;
const MAX_NAME_CHARS: usize = 128;
const MAX_PROPS: usize = 100;
const MAX_TEXT_CHARS: usize = 10_000;
const MAX_LIST_ITEMS: usize = 200;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
pub enum PartEdit {
    Add {
        part_id: String,
        part: Part,
    },
    Set {
        part_id: String,
        props: BTreeMap<String, Option<PartValue>>,
    },
    Link {
        part_id: String,
        opens_id: Option<Uuid>,
    },
    Move {
        part_id: String,
        place: PartPlace,
    },
    Remove {
        part_id: String,
        /// Only a part that holds nothing. Undo takes out what it added, and leaves what was filled since.
        #[serde(default)]
        if_empty: bool,
    },
}

impl PartEdit {
    /// The screen that this edit newly makes a part open.
    pub fn opens_id(&self) -> Option<Uuid> {
        match self {
            Self::Add { part, .. } => part.opens_id,
            Self::Link { opens_id, .. } => *opens_id,
            Self::Set { .. } | Self::Move { .. } | Self::Remove { .. } => None,
        }
    }
}

/// The part itself and everything in it; a circle in the middle of a request must not loop.
fn branch_of(parts: &Parts, root_id: &str) -> Vec<String> {
    let mut children: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
    for (part_id, part) in parts {
        if let Some(parent) = &part.place.parent {
            children.entry(parent).or_default().push(part_id);
        }
    }
    let mut seen = HashSet::from([root_id]);
    let mut branch = vec![root_id];
    let mut next = 0;
    while let Some(&part_id) = branch.get(next) {
        next += 1;
        for &child in children.get(part_id).into_iter().flatten() {
            if seen.insert(child) {
                branch.push(child);
            }
        }
    }

    branch.into_iter().map(str::to_owned).collect()
}

fn existing<'a>(parts: &'a mut Parts, part_id: &str) -> Result<&'a mut Part, &'static str> {
    parts.get_mut(part_id).ok_or("A part of this change was removed.")
}

/// The order of the edits counts, so the last change of an option wins. Returns whether a part that was to go stays,
/// because something is in it.
pub fn apply(parts: &mut Parts, edits: &[PartEdit]) -> Result<bool, &'static str> {
    let mut is_kept = false;
    for edit in edits {
        match edit {
            PartEdit::Add { part_id, part } => {
                if parts.insert(part_id.clone(), part.clone()).is_some() {
                    return Err("A part with this id is already on the screen.");
                }
            }
            PartEdit::Set { part_id, props } => {
                let part = existing(parts, part_id)?;
                for (name, value) in props {
                    match value {
                        Some(value) => part.props.insert(name.clone(), value.clone()),
                        None => part.props.remove(name),
                    };
                }
            }
            PartEdit::Link { part_id, opens_id } => existing(parts, part_id)?.opens_id = *opens_id,
            PartEdit::Move { part_id, place } => existing(parts, part_id)?.place = place.clone(),
            PartEdit::Remove {
                part_id,
                if_empty: true,
            } => {
                if parts.values().any(|part| part.place.parent.as_ref() == Some(part_id)) {
                    is_kept = true;
                } else {
                    parts.remove(part_id);
                }
            }
            PartEdit::Remove { part_id, .. } => {
                existing(parts, part_id)?;
                for part_id in branch_of(parts, part_id) {
                    parts.remove(&part_id);
                }
            }
        }
    }

    Ok(is_kept)
}

/// Moves the part and everything in it, as it is in `source` now, into `parts`. Returns the id it has there.
pub fn take(parts: &mut Parts, source: &mut Parts, part_id: &str, place: PartPlace) -> Result<String, &'static str> {
    existing(source, part_id)?;
    let branch = branch_of(source, part_id);
    // A screen and its copy have parts with the same ids.
    let new_ids: HashMap<&str, String> = branch
        .iter()
        .map(|id| {
            let mut new_id = id.clone();
            while parts.contains_key(&new_id) {
                new_id = laravel::str::uuid()
                    .to_string()
                    .chars()
                    .take(NEW_PART_ID_CHARS)
                    .collect();
            }

            (id.as_str(), new_id)
        })
        .collect();
    let new_id = |id: &str| new_ids.get(id).cloned().unwrap_or_else(|| id.to_owned());

    for id in &branch {
        let Some(mut part) = source.remove(id) else {
            continue;
        };
        if id == part_id {
            part.place = place.clone();
        } else {
            part.place.parent = part.place.parent.map(|parent| new_id(&parent));
        }
        parts.insert(new_id(id), part);
    }

    Ok(new_id(part_id))
}

fn is_name(text: &str, max_chars: usize) -> bool {
    !text.is_empty()
        && text.len() <= max_chars
        && text
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-' | b'.'))
}

/// `own:<mockup_id>` for a component of the project.
pub fn own_id(kind: &str) -> Option<Uuid> {
    // Postgres reads the same text again, and it takes only the usual form.
    kind.strip_prefix("own:")
        .filter(|id| id.len() == UUID_CHARS)?
        .parse()
        .ok()
}

fn is_value(value: &PartValue) -> bool {
    let is_text = |text: &String| text.chars().count() <= MAX_TEXT_CHARS;
    match value {
        PartValue::Text(text) => is_text(text),
        PartValue::List(items) => items.len() <= MAX_LIST_ITEMS && items.iter().all(is_text),
        PartValue::Number(_) | PartValue::Flag(_) => true,
    }
}

fn is_part(part_id: &str, part: &Part) -> bool {
    is_name(part_id, MAX_PART_ID_CHARS)
        && (own_id(&part.kind).is_some() || is_name(&part.kind, MAX_NAME_CHARS))
        && is_name(&part.place.slot, MAX_NAME_CHARS)
        && part.props.len() <= MAX_PROPS
        && part
            .props
            .iter()
            .all(|(name, value)| is_name(name, MAX_NAME_CHARS) && is_value(value))
}

pub fn validate(parts: &Parts) -> Result<(), &'static str> {
    if parts.len() > MAX_PARTS {
        return Err("A screen can have at most 2,000 parts.");
    }
    if !parts.iter().all(|(part_id, part)| is_part(part_id, part)) {
        return Err("A part has a name or a value that is not allowed.");
    }

    // The level of each part that is known to reach the top of the screen.
    let mut levels: HashMap<&str, usize> = HashMap::with_capacity(parts.len());
    for part_id in parts.keys() {
        let mut path: Vec<&str> = Vec::new();
        let mut current = Some(part_id.as_str());
        while let Some(id) = current.filter(|id| !levels.contains_key(id)) {
            if path.len() > parts.len() {
                return Err("A part cannot be inside itself.");
            }
            let part = parts
                .get(id)
                .ok_or("A part is inside a part that is not on the screen.")?;
            path.push(id);
            current = part.place.parent.as_deref();
        }
        let mut level = current.and_then(|id| levels.get(id)).copied().unwrap_or_default();
        for id in path.into_iter().rev() {
            level += 1;
            if level > MAX_DEPTH {
                return Err("Parts can be at most 64 levels deep.");
            }
            levels.insert(id, level);
        }
    }

    Ok(())
}
