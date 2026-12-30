use std::collections::{HashMap, HashSet};

use laravel::str::Uuid;
use laravel::validation::invalid;

use crate::actions::plans::board::board_rows;
use crate::actions::plans::draw::page_ids;
use crate::models::{ArrowHeads, BoardShape, FactBody, FactKind, Plan, PlanItem, PlanItemKind};
use crate::rules::strip_hidden_characters;

/// The limit of the columns of an issue and an epic.
const MAX_DESCRIPTION_CHARS: usize = 100_000;
const MAX_FLOW_NODES: usize = 60;
const MAX_LABEL_CHARS: usize = 80;

fn one_line(text: &str) -> String {
    strip_hidden_characters(&text.split_whitespace().collect::<Vec<_>>().join(" "))
}

fn facts_of(rows: &[PlanItem]) -> impl Iterator<Item = &FactBody> {
    rows.iter().filter_map(|row| row.body.0.fact.as_ref())
}

/// Each open question with the drafts it still names; one that names none belongs to the epic.
fn questions(facts: &[PlanItem], draft_ids: &HashSet<Uuid>) -> impl Iterator<Item = (String, Vec<Uuid>)> {
    facts_of(facts)
        .filter(|fact| fact.kind == FactKind::Question)
        .map(|fact| {
            let named = fact
                .issue_item_ids
                .iter()
                .copied()
                .filter(|id| draft_ids.contains(id))
                .collect();

            (format!("Ask before you build this: {}", one_line(&fact.text)), named)
        })
}

fn joined(parts: Vec<String>) -> laravel::Result<String> {
    let parts: Vec<String> = parts.into_iter().filter(|part| !part.is_empty()).collect();
    let text = parts.join("\n\n");
    if text.chars().count() > MAX_DESCRIPTION_CHARS {
        invalid!(description => "The plan has too much text for one description. Shorten its texts or facts.");
    }

    Ok(text)
}

/// The text of a new epic: its own, then the key facts, the flow of the board and the general questions.
pub(super) fn epic_description(
    text: &str,
    facts: &[PlanItem],
    draft_ids: &HashSet<Uuid>,
    flow: Option<&str>,
) -> laravel::Result<String> {
    let key_facts: Vec<String> = facts_of(facts)
        .filter_map(|fact| {
            let kind = match fact.kind {
                FactKind::Decision => "Decision",
                FactKind::Constraint => "Constraint",
                FactKind::User if fact.is_pinned => "User",
                FactKind::Metric if fact.is_pinned => "Metric",
                FactKind::Risk if fact.is_pinned => "Risk",
                _ => return None,
            };

            Some(format!("- {kind}: {}", one_line(&fact.text)))
        })
        .collect();

    let mut parts = vec![text.to_owned()];
    if !key_facts.is_empty() {
        parts.push(format!("## Key facts\n\n{}", key_facts.join("\n")));
    }
    if let Some(flow) = flow {
        parts.push(format!("## Flow\n\n```mermaid\n{flow}\n```"));
    }
    let general = questions(facts, draft_ids).filter(|(_, named)| named.is_empty());
    parts.extend(general.map(|(question, _)| question));

    joined(parts)
}

pub(super) fn issue_description(
    draft: &PlanItem,
    facts: &[PlanItem],
    draft_ids: &HashSet<Uuid>,
    takes_general_questions: bool,
) -> laravel::Result<String> {
    let asked = questions(facts, draft_ids)
        .filter(|(_, named)| named.contains(&draft.id) || (takes_general_questions && named.is_empty()));
    let mut parts = vec![draft.body.description.clone()];
    parts.extend(asked.map(|(question, _)| question));

    joined(parts)
}

/// Text of a person or an agent, so nothing in it may end the label or the code block.
fn label(text: &str) -> String {
    let escaped: String = one_line(text)
        .chars()
        .take(MAX_LABEL_CHARS)
        .map(|character| match character {
            '"' => "#quot;".to_owned(),
            '#' => "#35;".to_owned(),
            '&' => "#amp;".to_owned(),
            '<' => "#lt;".to_owned(),
            '>' => "#gt;".to_owned(),
            '`' => "#96;".to_owned(),
            other => other.to_string(),
        })
        .collect();

    // Mermaid refuses an empty label.
    if escaped.is_empty() { " ".to_owned() } else { escaped }
}

fn text_of(row: &PlanItem) -> &str {
    row.body
        .board
        .as_ref()
        .and_then(|board| board.text.as_deref())
        .unwrap_or_default()
}

/// The shapes and arrows of the first page of the board as a Mermaid diagram, or nothing without a flow.
pub(super) async fn flow_of(plan: &Plan) -> laravel::Result<Option<String>> {
    let rows = board_rows(plan).await?;
    let pages = page_ids(&rows);
    let first = pages.first().copied();
    let shapes: HashMap<Uuid, &PlanItem> = rows
        .iter()
        .filter(|row| row.kind == PlanItemKind::Shape && row.deleted_at.is_none())
        .filter(|row| row.page_id.filter(|id| pages.contains(id)).or(first) == first)
        .map(|row| (row.id, row))
        .collect();
    let arrows: Vec<(&PlanItem, Uuid, Uuid)> = rows
        .iter()
        .filter(|row| row.kind == PlanItemKind::Arrow && row.deleted_at.is_none())
        .filter_map(|row| Some((row, row.from_id?, row.to_id?)))
        .filter(|(_, from_id, to_id)| shapes.contains_key(from_id) && shapes.contains_key(to_id))
        .collect();

    let connected: HashSet<Uuid> = arrows
        .iter()
        .flat_map(|(_, from_id, to_id)| [*from_id, *to_id])
        .collect();
    let mut nodes: Vec<&PlanItem> = connected.iter().filter_map(|id| shapes.get(id).copied()).collect();
    if nodes.is_empty() {
        return Ok(None);
    }
    // Top to bottom, then left to right, as the board shows them.
    nodes.sort_by(|a, b| {
        let place = |row: &PlanItem| (row.y.unwrap_or_default(), row.x.unwrap_or_default());
        let ((a_y, a_x), (b_y, b_x)) = (place(a), place(b));

        a_y.total_cmp(&b_y).then(a_x.total_cmp(&b_x)).then(a.id.cmp(&b.id))
    });
    nodes.truncate(MAX_FLOW_NODES);

    let mut lines = vec!["flowchart TD".to_owned()];
    for (number, node) in nodes.iter().enumerate() {
        let text = label(text_of(node));
        let shape = match node.body.board.as_ref().and_then(|board| board.shape) {
            Some(BoardShape::Decision) => format!("{{\"{text}\"}}"),
            Some(BoardShape::Ellipse) => format!("([\"{text}\"])"),
            _ => format!("[\"{text}\"]"),
        };
        lines.push(format!("    n{number}{shape}"));
    }
    let numbers: HashMap<Uuid, usize> = nodes
        .iter()
        .enumerate()
        .map(|(number, node)| (node.id, number))
        .collect();
    for (arrow, from_id, to_id) in arrows {
        let (Some(from), Some(to)) = (numbers.get(&from_id), numbers.get(&to_id)) else {
            continue;
        };
        let heads = arrow.body.board.as_ref().and_then(|board| board.heads);
        let link = if heads == Some(ArrowHeads::None) { "---" } else { "-->" };
        let text = text_of(arrow);
        let text = if text.is_empty() {
            String::new()
        } else {
            format!("|\"{}\"|", label(text))
        };
        lines.push(format!("    n{from} {link}{text} n{to}"));
    }

    Ok(Some(lines.join("\n")))
}
