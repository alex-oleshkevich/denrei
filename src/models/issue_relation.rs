use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum RelationKind {
    Blocks,
    Related,
    Duplicate,
}

#[model]
pub struct IssueRelation {
    #[key]
    pub issue_id: Uuid,
    pub related_issue_id: Uuid,
    pub kind: RelationKind,
    pub created_at: Timestamp,
}
