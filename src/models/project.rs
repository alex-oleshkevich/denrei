use laravel::model::{HasMany, model};
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use crate::models::Repository;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum Hue {
    Red,
    Orange,
    Amber,
    Green,
    Teal,
    Blue,
    Indigo,
    Purple,
    Pink,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum VersionScheme {
    None,
    Semver,
    Calver,
}

#[model]
pub struct Project {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub key: String,
    pub name: String,
    pub hue: Hue,
    #[default]
    pub next_issue_number: i32,
    #[default]
    pub version_scheme: VersionScheme,
    #[default]
    pub calver_format: String,
    #[default]
    pub close_on_merge: bool,
    #[default]
    pub require_passed_criteria: bool,
    #[default]
    pub wake_on_ci_errors: bool,
    #[default]
    pub wake_on_reviews: bool,
    pub assistant_provider_id: Option<Uuid>,
    pub assistant_model: Option<String>,
    pub assistant_effort: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[has_many]
    pub repositories: HasMany<Repository>,
}
