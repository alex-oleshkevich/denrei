use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum ReferenceKind {
    Image,
    Pdf,
    Video,
    Html,
    Link,
    File,
}

#[model]
pub struct Reference {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub file_id: Option<Uuid>,
    pub url: Option<String>,
    pub name: String,
    pub kind: ReferenceKind,
    #[default]
    pub summary: String,
    pub added_by: Uuid,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
