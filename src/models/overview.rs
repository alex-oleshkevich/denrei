use laravel::db::Json;
use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use rmcp::schemars;
use serde::{Deserialize, Serialize};

#[model]
pub struct Overview {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Option<Uuid>,
    pub loop_id: Option<Uuid>,
    pub author_id: Option<Uuid>,
    pub title: Option<String>,
    #[default]
    pub blocks: Json<Vec<OverviewBlock>>,
    pub written_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

/// `aside: true` puts a block in the side column.
#[derive(Clone, Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum OverviewBlock {
    List {
        /// 1 to 40 characters, such as Now, Next or Done.
        heading: String,
        /// 1 to 7.
        items: Vec<ListItem>,
        #[serde(skip_serializing_if = "Option::is_none")]
        aside: Option<bool>,
    },
    Goals {
        #[serde(skip_serializing_if = "Option::is_none")]
        heading: Option<String>,
        /// At most 50.
        #[schemars(with = "Vec<String>")]
        epic_ids: Vec<Uuid>,
        #[serde(skip_serializing_if = "Option::is_none")]
        aside: Option<bool>,
    },
    PullRequests {
        #[serde(skip_serializing_if = "Option::is_none")]
        heading: Option<String>,
        /// At most 50.
        #[schemars(with = "Vec<String>")]
        pull_request_ids: Vec<Uuid>,
        #[serde(skip_serializing_if = "Option::is_none")]
        aside: Option<bool>,
    },
    Releases {
        #[serde(skip_serializing_if = "Option::is_none")]
        heading: Option<String>,
        /// At most 50.
        #[schemars(with = "Vec<String>")]
        release_ids: Vec<Uuid>,
        #[serde(skip_serializing_if = "Option::is_none")]
        aside: Option<bool>,
    },
}

#[derive(Clone, Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ListItem {
    /// Plain text, 1 to 80 characters.
    pub text: String,
    /// What the row opens: issue:DEN-12, epic:<id>, release:<id> or pull_request:<id>.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub link: Option<String>,
}
