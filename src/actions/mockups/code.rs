//! A screen as the short code an agent writes, the same shape as the editor's "Copy as code".

use std::collections::{BTreeMap, HashMap};

use laravel::str::Uuid;

use super::catalog::{ComponentOption, MAIN_SLOT, OptionKind, accepts, built_in, offered_options};
use super::parts::own_id;
use crate::models::{Part, PartValue, Parts};

const INDENT: &str = "    ";
const LINE_LENGTH: usize = 100;

/// A component of the project as the screen uses it.
pub struct CodeComponent<'a> {
    pub mockup_id: Uuid,
    pub name: &'a str,
    pub parts: &'a Parts,
}

/// The ids in each slot of each part, first to last.
type Slots<'a> = BTreeMap<(Option<&'a str>, &'a str), Vec<&'a str>>;

fn slots_of(parts: &Parts) -> Slots<'_> {
    let mut slots = Slots::new();
    for (part_id, part) in parts {
        slots
            .entry((part.place.parent.as_deref(), part.place.slot.as_str()))
            .or_default()
            .push(part_id);
    }
    let order = |id: &str| parts.get(id).map_or(0.0, |part| part.place.order);
    for ids in slots.values_mut() {
        ids.sort_by(|a, b| order(a).total_cmp(&order(b)).then_with(|| a.cmp(b)));
    }

    slots
}

/// The slots that the catalog knows, then those that it has lost.
fn slot_names<'a>(part: &Part, part_id: &str, slots: &Slots<'a>) -> Vec<&'a str> {
    let mut names: Vec<&'a str> = built_in(&part.kind)
        .map(|component| component.slots.iter().map(|slot| slot.name.as_str()).collect())
        .unwrap_or_default();
    for (parent, name) in slots.keys() {
        if *parent == Some(part_id) && !names.contains(name) {
            names.push(name);
        }
    }

    names
}

fn in_tree_order<'a>(slots: &Slots<'a>, parent: Option<&str>, found: &mut Vec<&'a str>) {
    for ((holder, _), ids) in slots {
        if *holder != parent {
            continue;
        }
        for &id in ids {
            found.push(id);
            in_tree_order(slots, Some(id), found);
        }
    }
}

fn indent(code: &str) -> String {
    code.lines()
        .map(|line| {
            if line.is_empty() {
                String::new()
            } else {
                format!("{INDENT}{line}")
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn json(value: &PartValue) -> String {
    match value {
        PartValue::Text(text) => serde_json::Value::from(text.as_str()).to_string(),
        PartValue::Number(number) => number.to_string(),
        PartValue::Flag(flag) => flag.to_string(),
        PartValue::List(items) => serde_json::Value::from(items.clone()).to_string(),
    }
}

fn attribute(name: &str, value: &PartValue) -> String {
    match value {
        PartValue::Flag(true) => name.to_owned(),
        PartValue::Text(text) if !text.contains(['"', '\n']) => format!("{name}=\"{text}\""),
        _ => format!("{name}={{{}}}", json(value)),
    }
}

fn pascal(words: &str) -> String {
    words
        .split(|c: char| !c.is_alphanumeric())
        .flat_map(|word| {
            let mut letters = word.chars();
            letters.next().into_iter().flat_map(char::to_uppercase).chain(letters)
        })
        .collect()
}

fn camel(words: &str) -> String {
    let name = pascal(words);
    let mut letters = name.chars();

    letters
        .next()
        .into_iter()
        .flat_map(char::to_lowercase)
        .chain(letters)
        .collect()
}

fn value_of<'a>(option: &'a ComponentOption, value: Option<&'a PartValue>) -> &'a PartValue {
    value.filter(|value| accepts(option, value)).unwrap_or(&option.fallback)
}

/// What a copy of a component changes, each option named after its part, such as `buttonText`.
fn own_attributes(part: &Part, component: &Parts) -> Vec<String> {
    let offered = offered_options(component);
    let slots = slots_of(component);
    let mut ids = Vec::new();
    in_tree_order(&slots, None, &mut ids);

    let mut seen: HashMap<String, usize> = HashMap::new();
    let mut attributes = Vec::new();
    for part_id in ids {
        let Some(inner) = component.get(part_id) else {
            continue;
        };
        let Some(entry) = built_in(&inner.kind) else {
            continue;
        };
        for (offered_name, option_name) in &offered {
            if offered_name.rsplit_once('.').map(|(id, _)| id) != Some(part_id) {
                continue;
            }
            let Some(option) = entry.options.get(*option_name) else {
                continue;
            };
            let label = format!("{} {option_name}", entry.label);
            let count = seen.entry(label.clone()).or_default();
            *count += 1;
            let name = match *count {
                1 => camel(&label),
                number => camel(&format!("{label} {number}")),
            };
            let fallback = value_of(option, inner.props.get(*option_name));
            let value = part
                .props
                .get(offered_name)
                .filter(|value| accepts(option, value))
                .unwrap_or(fallback);
            if value != fallback {
                attributes.push(attribute(&name, value));
            }
        }
    }

    attributes
}

struct Writer<'a> {
    parts: &'a Parts,
    slots: Slots<'a>,
    components: &'a [CodeComponent<'a>],
    /// The keys of the screens that parts open.
    keys: &'a HashMap<Uuid, String>,
}

impl Writer<'_> {
    /// The tag, its attributes and the text between the tags.
    fn head_of<'p>(&self, part: &'p Part) -> (String, Vec<String>, Option<&'p str>) {
        let sizes = ["width", "height"].into_iter().filter_map(|name| {
            let size = part.props.get(name)?;
            let is_size = match size {
                PartValue::Number(_) => true,
                PartValue::Text(text) => text == "fill" || text == "fit",
                PartValue::Flag(_) | PartValue::List(_) => false,
            };

            is_size.then(|| attribute(name, size))
        });
        let opens = part
            .opens_id
            .and_then(|id| self.keys.get(&id))
            .map(|key| attribute("opens", &PartValue::Text(key.clone())));

        let component =
            own_id(&part.kind).and_then(|id| self.components.iter().find(|component| component.mockup_id == id));
        if let Some(component) = component {
            let mut tag = pascal(component.name);
            if tag.is_empty() {
                tag = "Component".to_owned();
            }
            let mut attributes = own_attributes(part, component.parts);
            attributes.extend(sizes.chain(opens));

            return (tag, attributes, None);
        }

        let mut attributes = Vec::new();
        let mut text = None;
        let options = built_in(&part.kind).map(|component| &component.options);
        for (name, option) in options.into_iter().flatten() {
            let value = value_of(option, part.props.get(name));
            match value {
                PartValue::Text(written) if name == "text" => text = Some(written.as_str()),
                PartValue::Text(written) if option.kind == OptionKind::Text => {
                    if !written.is_empty() {
                        attributes.push(attribute(name, value));
                    }
                }
                _ if value != &option.fallback => attributes.push(attribute(name, value)),
                _ => {}
            }
        }
        attributes.extend(sizes.chain(opens));

        (part.kind.clone(), attributes, text)
    }

    fn part(&self, part_id: &str) -> String {
        let Some(part) = self.parts.get(part_id) else {
            return String::new();
        };
        let (tag, mut attributes, text) = self.head_of(part);

        for name in slot_names(part, part_id, &self.slots) {
            if name == MAIN_SLOT {
                continue;
            }
            let code = self.slot(Some(part_id), name);
            if code.is_empty() {
                continue;
            }
            let is_one = self.slots.get(&(Some(part_id), name)).is_some_and(|ids| ids.len() == 1);
            attributes.push(if is_one {
                format!("{name}={{\n{}\n}}", indent(&code))
            } else {
                format!("{name}={{\n{INDENT}<>\n{}\n{INDENT}</>\n}}", indent(&indent(&code)))
            });
        }

        let mut head = tag.clone();
        for attribute in &attributes {
            head.push(' ');
            head.push_str(attribute);
        }
        let is_short = head.len() < LINE_LENGTH && !head.contains('\n');
        if !is_short {
            head = format!("{tag}\n{}\n", indent(&attributes.join("\n")));
        }

        let children = self.slot(Some(part_id), MAIN_SLOT);
        if !children.is_empty() {
            return format!("<{head}>\n{}\n</{tag}>", indent(&children));
        }
        match text.filter(|text| !text.is_empty()) {
            Some(text) if text.contains(['{', '}', '<', '>', '\n']) => {
                format!("<{head}>{{{}}}</{tag}>", serde_json::Value::from(text))
            }
            Some(text) => format!("<{head}>{text}</{tag}>"),
            None if is_short => format!("<{head} />"),
            None => format!("<{head}/>"),
        }
    }

    fn slot(&self, parent: Option<&str>, name: &str) -> String {
        let ids = self.slots.get(&(parent, name)).map(Vec::as_slice).unwrap_or_default();

        ids.iter().map(|id| self.part(id)).collect::<Vec<_>>().join("\n")
    }
}

/// The parts as code, such as `<Button variant="outline">Retry</Button>`, with options at their default left out.
pub fn screen_code(parts: &Parts, components: &[CodeComponent<'_>], keys: &HashMap<Uuid, String>) -> String {
    let writer = Writer {
        parts,
        slots: slots_of(parts),
        components,
        keys,
    };

    writer.slot(None, MAIN_SLOT)
}
