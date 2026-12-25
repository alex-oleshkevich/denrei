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
    Text {
        /// At most 4000 characters. Link a name as [label](issue:DEN-12), [label](epic:<id>),
        /// [label](release:<id>) or [label](pull_request:<id>). No HTML, no web addresses.
        text: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        aside: Option<bool>,
    },
    News {
        /// At most 80 characters.
        #[serde(skip_serializing_if = "Option::is_none")]
        heading: Option<String>,
        /// At most 20.
        items: Vec<NewsItem>,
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
pub struct NewsItem {
    /// At most 300 characters, with the same links as a text block.
    pub text: String,
    /// When it happened, RFC 3339.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schemars(with = "Option<String>")]
    pub at: Option<Timestamp>,
}
