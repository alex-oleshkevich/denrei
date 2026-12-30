use std::collections::BTreeMap;
use std::sync::OnceLock;

use serde::Deserialize;
use serde_json::Value;

use super::parts::{PartEdit, own_id, validate};
use crate::models::{Mockup, Part, PartPlace, PartValue, Parts};

/// The UI's component catalog, written by `just mockup-catalog`.
const CATALOG_JSON: &str = include_str!("../../../resources/mockup-catalog.json");
pub(super) const MAIN_SLOT: &str = "children";
/// The option of a part that names what each copy of its component can change.
const OFFERED: &str = "offered";
const ECHOED_CHARS: usize = 64;

#[derive(Deserialize)]
struct Catalog {
    components: Vec<Component>,
    icons: Vec<String>,
}

#[derive(Deserialize)]
pub(super) struct Component {
    r#type: String,
    pub(super) label: String,
    pub(super) options: BTreeMap<String, ComponentOption>,
    pub(super) slots: Vec<Slot>,
}

#[derive(Deserialize)]
pub(super) struct ComponentOption {
    pub(super) kind: OptionKind,
    #[serde(default)]
    values: Vec<String>,
    max: Option<f64>,
    pub(super) fallback: PartValue,
}

#[derive(Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum OptionKind {
    Text,
    Choice,
    Flag,
    Number,
    Icon,
    List,
}

#[derive(Deserialize)]
pub(super) struct Slot {
    pub(super) name: String,
}

#[expect(
    clippy::expect_used,
    reason = "the file is compiled in and the export script writes it"
)]
pub fn catalog_value() -> &'static Value {
    static VALUE: OnceLock<Value> = OnceLock::new();

    VALUE.get_or_init(|| serde_json::from_str(CATALOG_JSON).expect("a JSON catalog"))
}

#[expect(
    clippy::expect_used,
    reason = "the file is compiled in and the export script writes it"
)]
fn catalog() -> &'static Catalog {
    static CATALOG: OnceLock<Catalog> = OnceLock::new();

    CATALOG.get_or_init(|| serde_json::from_str(CATALOG_JSON).expect("a catalog"))
}

fn echoed(text: &str) -> String {
    text.chars().take(ECHOED_CHARS).collect()
}

fn joined<'a>(names: impl Iterator<Item = &'a str>) -> String {
    names.collect::<Vec<_>>().join(", ")
}

pub(super) fn built_in(kind: &str) -> Option<&'static Component> {
    catalog().components.iter().find(|component| component.r#type == kind)
}

fn component(kind: &str, components: &[Mockup]) -> Result<&'static Component, String> {
    built_in(kind).ok_or_else(|| {
        let own = components.iter().map(|own| format!(", own:{} ({})", own.id, own.name));

        format!(
            "Unknown component '{}'. Valid: {}{}.",
            echoed(kind),
            joined(catalog().components.iter().map(|component| component.r#type.as_str())),
            own.collect::<String>()
        )
    })
}

fn own_component<'a>(kind: &str, components: &'a [Mockup]) -> Option<&'a Mockup> {
    let id = own_id(kind)?;

    components.iter().find(|component| component.id == id)
}

/// The options that a copy of a component of the project can change, named `<part_id>.<option>`.
pub fn offered_options(component_parts: &Parts) -> Vec<(String, &'static str)> {
    component_parts
        .iter()
        .filter_map(|(part_id, part)| match part.props.get(OFFERED)? {
            PartValue::List(names) => Some((part_id, &part.kind, names)),
            _ => None,
        })
        .flat_map(|(part_id, kind, names)| {
            let found = catalog().components.iter().find(|component| &component.r#type == kind);

            names.iter().filter_map(move |name| {
                let (name, _) = found?.options.get_key_value(name)?;

                Some((format!("{part_id}.{name}"), name.as_str()))
            })
        })
        .collect()
}

fn options_of(kind: &str, components: &[Mockup]) -> Result<BTreeMap<String, &'static ComponentOption>, String> {
    let Some(own) = own_component(kind, components) else {
        let found = component(kind, components)?;

        return Ok(found
            .options
            .iter()
            .map(|(name, option)| (name.clone(), option))
            .collect());
    };
    let Some(parts) = &own.parts else {
        return Ok(BTreeMap::new());
    };

    Ok(offered_options(&parts.0)
        .into_iter()
        .filter_map(|(offered, name)| {
            let (part_id, _) = offered.rsplit_once('.')?;
            let option = component(&parts.0.get(part_id)?.kind, components)
                .ok()?
                .options
                .get(name)?;

            Some((offered.clone(), option))
        })
        .collect())
}

pub(super) fn accepts(option: &ComponentOption, value: &PartValue) -> bool {
    let max = option.max.unwrap_or(f64::MAX);
    match (option.kind, value) {
        (OptionKind::Text, PartValue::Text(_))
        | (OptionKind::Flag, PartValue::Flag(_))
        | (OptionKind::List, PartValue::List(_)) => true,
        (OptionKind::Number, PartValue::Number(number)) => {
            number.as_f64().is_some_and(|number| (0.0..=max).contains(&number))
        }
        (OptionKind::Icon, PartValue::Text(icon)) => icon.is_empty() || catalog().icons.contains(icon),
        (OptionKind::Choice, PartValue::Text(choice)) => option.values.contains(choice),
        _ => false,
    }
}

fn check_value(kind: &str, name: &str, option: &ComponentOption, value: &PartValue) -> Result<(), String> {
    if accepts(option, value) {
        return Ok(());
    }
    let (max, icons) = (option.max.unwrap_or(f64::MAX), &catalog().icons);
    let allowed = match option.kind {
        OptionKind::Text => "a text".to_owned(),
        OptionKind::Flag => "true or false".to_owned(),
        OptionKind::List => "a list of texts".to_owned(),
        OptionKind::Number => format!("a number from 0 to {max}"),
        OptionKind::Icon => format!("one of: {}", icons.join(", ")),
        OptionKind::Choice => format!("one of: {}", option.values.join(", ")),
    };

    Err(format!("Option '{name}' of {} takes {allowed}.", echoed(kind)))
}

fn check_props<'a>(
    kind: &str,
    props: impl Iterator<Item = (&'a String, &'a PartValue)>,
    components: &[Mockup],
) -> Result<(), String> {
    let options = options_of(kind, components)?;
    for (name, value) in props {
        if name == OFFERED && own_id(kind).is_none() {
            let is_listed =
                matches!(value, PartValue::List(names) if names.iter().all(|name| options.contains_key(name)));
            if !is_listed {
                return Err(format!(
                    "Option '{OFFERED}' of {} takes a list of: {}.",
                    echoed(kind),
                    joined(options.keys().map(String::as_str))
                ));
            }
            continue;
        }
        let option = options.get(name).ok_or_else(|| {
            format!(
                "Unknown option '{}' of {}. Valid: {}.",
                echoed(name),
                echoed(kind),
                joined(options.keys().map(String::as_str))
            )
        })?;
        check_value(kind, name, option, value)?;
    }

    Ok(())
}

fn check_slot(parts: &Parts, place: &PartPlace, components: &[Mockup]) -> Result<(), String> {
    let Some(parent) = &place.parent else {
        if place.slot != MAIN_SLOT {
            return Err(format!("A part without a parent has the slot '{MAIN_SLOT}'."));
        }

        return Ok(());
    };
    // A parent that is not there is refused when the parts are stored.
    let Some(parent) = parts.get(parent) else {
        return Ok(());
    };
    let slots = match own_component(&parent.kind, components) {
        Some(_) => &[],
        None => component(&parent.kind, components)?.slots.as_slice(),
    };
    if slots.iter().any(|slot| slot.name == place.slot) {
        return Ok(());
    }
    if slots.is_empty() {
        return Err(format!("{} holds no parts.", echoed(&parent.kind)));
    }

    Err(format!(
        "Unknown slot '{}' of {}. Valid: {}.",
        echoed(&place.slot),
        parent.kind,
        joined(slots.iter().map(|slot| slot.name.as_str()))
    ))
}

fn check_part(parts: &Parts, part: &Part, components: &[Mockup]) -> Result<(), String> {
    check_props(&part.kind, part.props.iter(), components)?;

    check_slot(parts, &part.place, components)
}

/// A new screen or component: every part of it.
pub fn check_parts(parts: &Parts, components: &[Mockup]) -> Result<(), String> {
    // The limits first, so the check below never runs over more than a screen may hold.
    validate(parts)?;

    parts.values().try_for_each(|part| check_part(parts, part, components))
}

/// `parts` is what the screen holds after `edits`. Only what the edits name is checked: what is there already may be
/// older than the catalog, and stays.
pub fn check_edits(parts: &Parts, edits: &[PartEdit], components: &[Mockup]) -> Result<(), String> {
    for edit in edits {
        match edit {
            PartEdit::Add { part_id, .. } => {
                if let Some(part) = parts.get(part_id) {
                    check_part(parts, part, components)?;
                }
            }
            PartEdit::Set { part_id, props } => {
                if let Some(part) = parts.get(part_id) {
                    let set = props.iter().filter_map(|(name, value)| Some((name, value.as_ref()?)));
                    check_props(&part.kind, set, components)?;
                }
            }
            PartEdit::Move { part_id, .. } => {
                if let Some(part) = parts.get(part_id) {
                    check_slot(parts, &part.place, components)?;
                }
            }
            PartEdit::Link { .. } | PartEdit::Remove { .. } => {}
        }
    }

    Ok(())
}
