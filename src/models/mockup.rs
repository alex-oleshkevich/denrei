use std::collections::BTreeMap;

use laravel::db::{self, Json};
use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};
use serde_json::Number;

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum MockupKind {
    #[default]
    Screen,
    Component,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum Device {
    Phone,
    Tablet,
    Desktop,
}

/// All parts of one screen by their id.
pub type Parts = BTreeMap<String, Part>;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Part {
    #[serde(rename = "type")]
    pub kind: String,
    pub place: PartPlace,
    pub props: BTreeMap<String, PartValue>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opens_id: Option<Uuid>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PartPlace {
    pub parent: Option<String>,
    pub slot: String,
    pub order: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum PartValue {
    Text(String),
    Number(Number),
    Flag(bool),
    List(Vec<String>),
}

#[model]
pub struct Mockup {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Option<Uuid>,
    pub plan_id: Option<Uuid>,
    pub kind: MockupKind,
    pub number: Option<i32>,
    pub name: String,
    pub device: Option<Device>,
    pub parts: Option<Json<Parts>>,
    pub html: Option<String>,
    #[default]
    pub revision: i32,
    pub source_path: Option<String>,
    pub variant_of_id: Option<Uuid>,
    pub created_by: Uuid,
    pub deleted_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

/// A mockup without its content, which a list never loads.
#[derive(Clone, db::FromRow)]
pub struct MockupHead {
    pub id: Uuid,
    pub project_id: Option<Uuid>,
    pub plan_id: Option<Uuid>,
    pub kind: MockupKind,
    pub number: Option<i32>,
    pub name: String,
    pub device: Option<Device>,
    pub source_path: Option<String>,
    pub variant_of_id: Option<Uuid>,
    pub updated_at: Timestamp,
}

impl From<&Mockup> for MockupHead {
    fn from(mockup: &Mockup) -> Self {
        Self {
            id: mockup.id,
            project_id: mockup.project_id,
            plan_id: mockup.plan_id,
            kind: mockup.kind,
            number: mockup.number,
            name: mockup.name.clone(),
            device: mockup.device,
            source_path: mockup.source_path.clone(),
            variant_of_id: mockup.variant_of_id,
            updated_at: mockup.updated_at,
        }
    }
}

#[model(table = "mockup_comments")]
pub struct MockupComment {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub mockup_id: Uuid,
    pub part_id: Option<String>,
    pub x: f64,
    pub y: f64,
    pub body: String,
    pub author_id: Uuid,
    pub resolved_at: Option<Timestamp>,
    pub deleted_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
