use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum PullRequestState {
    Draft,
    Open,
    Merged,
    Closed,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum PullRequestChecks {
    Passing,
    Failing,
    Running,
}

#[model]
pub struct PullRequest {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub repository_id: Uuid,
    pub number: i32,
    pub title: String,
    pub state: PullRequestState,
    pub checks: Option<PullRequestChecks>,
    pub head_sha: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model]
pub struct PullRequestIssue {
    #[key]
    pub pull_request_id: Uuid,
    pub issue_id: Uuid,
}
