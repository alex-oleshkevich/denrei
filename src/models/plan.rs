use std::collections::{BTreeMap, BTreeSet};

use laravel::db::Json;
use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::Validate;
use rmcp::schemars;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::models::Hue;

#[model]
pub struct Plan {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Option<Uuid>,
    pub title: String,
    pub created_by: Uuid,
    pub deleted_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum PlanItemKind {
    Epic,
    Draft,
    Fact,
    Page,
    Sticky,
    Shape,
    Text,
    Arrow,
    Frame,
    Screen,
    Ink,
    Image,
    Card,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct PlanItemBody {
    pub title: String,
    pub description: String,
    pub criteria: Vec<String>,
    pub is_later: bool,
    /// Set on what Create made, to the time of that press, so Undo takes back one press and nothing else.
    pub made_at: Option<i64>,
    /// Set on an epic row that Create filled but did not make, so Undo leaves its epic alone.
    pub is_picked: bool,
    pub fact: Option<FactBody>,
    /// The look and the content of a board item.
    pub board: Option<BoardBody>,
    /// Set on a fact while it is a question of the current round.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub asked: Option<Asked>,
    /// The screens whose approval named this draft; Create links them to its issue.
    pub mockup_ids: Vec<Uuid>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Validate, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct AnswerOption {
    pub label: String,
    /// What follows from it, in a few words.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Asked {
    /// An answered question is a decision that says both, so this keeps it for a change of mind.
    pub question: String,
    pub options: Vec<AnswerOption>,
    /// The index of the option that the agent would take.
    pub recommended: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub answer: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum FactKind {
    Decision,
    Constraint,
    User,
    Metric,
    Risk,
    Question,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FactBody {
    pub kind: FactKind,
    pub text: String,
    pub is_pinned: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<FactSource>,
    /// The draft issues that an open question blocks; with none it belongs to the epic.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub issue_item_ids: Vec<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub memory: Option<SavedMemory>,
}

/// Where a fact came from: a message of the plan's chat, or a web page.
#[derive(Clone, Debug, Default, Serialize, Deserialize, Validate)]
#[serde(deny_unknown_fields)]
pub struct FactSource {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub entry_id: Option<Uuid>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

/// The project memory that a press of Create made of a decision.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct SavedMemory {
    pub memory_id: Uuid,
    pub batch: i64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum BoardShape {
    Box,
    Step,
    Ellipse,
    Decision,
    Actor,
    Triangle,
    Io,
    Data,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum TextSize {
    Small,
    Medium,
    Large,
    Title,
    Display,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum TextAlign {
    Left,
    Center,
    Right,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum LineStyle {
    Straight,
    Elbow,
    Curved,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum ArrowHeads {
    None,
    End,
    Both,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, Validate)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, Validate)]
pub struct Drawn {
    pub w: f64,
    pub h: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum CardKind {
    Issue,
    Epic,
    Release,
}

/// Only which thing a card shows; how it is called is read each time.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Validate)]
pub struct CardRef {
    pub kind: CardKind,
    pub target_id: Uuid,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, Validate)]
#[serde(deny_unknown_fields)]
pub struct BoardBody {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hue: Option<Hue>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_locked: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shape: Option<BoardShape>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<TextSize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_bold: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub align: Option<TextAlign>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<LineStyle>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub heads: Option<ArrowHeads>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub points: Option<Vec<Point>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub drawn: Option<Drawn>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pen_width: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<CardRef>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct PlanChanges {
    #[serde(default)]
    pub agent_id: Option<Uuid>,
    /// The rows where a person changed what the agent had written before it wrote again.
    #[serde(default, skip_serializing_if = "BTreeSet::is_empty")]
    pub kept: BTreeSet<String>,
    /// `plan`, `item:<id>` and `screen:<id>` (a component too), each with what it was before the reply and after it.
    #[serde(flatten)]
    pub rows: BTreeMap<String, (Value, Value)>,
}

/// One agent reply, or one call of an agent outside the chat, as what it changed.
#[model]
pub struct PlanChange {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub plan_id: Uuid,
    pub prompt_entry_id: Option<Uuid>,
    pub changes: Json<PlanChanges>,
    pub undone_at: Option<Timestamp>,
    pub created_at: Timestamp,
}

#[model]
pub struct PlanItem {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub plan_id: Uuid,
    pub kind: PlanItemKind,
    pub body: Json<PlanItemBody>,
    pub sort_order: Option<f64>,
    pub epic_item_id: Option<Uuid>,
    pub epic_id: Option<Uuid>,
    pub issue_id: Option<Uuid>,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub w: Option<f64>,
    pub h: Option<f64>,
    pub z: Option<f64>,
    pub page_id: Option<Uuid>,
    pub frame_id: Option<Uuid>,
    pub mockup_id: Option<Uuid>,
    pub file_id: Option<Uuid>,
    pub from_id: Option<Uuid>,
    pub to_id: Option<Uuid>,
    pub deleted_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
