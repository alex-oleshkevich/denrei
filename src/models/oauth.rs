use laravel::db::Json;
use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::Timestamp;

#[model]
pub struct OauthClient {
    #[key]
    pub id: String,
    pub name: String,
    pub redirect_uris: Json<Vec<String>>,
    pub created_at: Timestamp,
}

#[model]
pub struct Connection {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub user_id: Uuid,
    pub client_id: Option<String>,
    pub name: Option<String>,
    pub scope: String,
    #[serde(skip)]
    pub secret_hash: Vec<u8>,
    #[serde(skip)]
    pub previous_secret_hash: Option<Vec<u8>>,
    pub rotated_at: Option<Timestamp>,
    #[serde(skip)]
    pub access_token_hash: Option<Vec<u8>>,
    pub access_expires_at: Option<Timestamp>,
    pub expires_at: Option<Timestamp>,
    pub last_used_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub revoked_at: Option<Timestamp>,
    pub project_ids: Option<Json<Vec<Uuid>>>,
    pub granted_by: Option<Uuid>,
}

#[model]
pub struct OauthCode {
    pub id: Uuid,
    pub kind: String,
    #[serde(skip)]
    pub code_hash: Vec<u8>,
    pub user_code: Option<String>,
    pub client_id: String,
    pub redirect_uri: Option<String>,
    pub code_challenge: Option<String>,
    pub scope: Option<String>,
    pub workspace_id: Option<Uuid>,
    pub user_id: Option<Uuid>,
    #[default]
    pub status: String,
    #[default]
    pub interval_seconds: i32,
    pub last_polled_at: Option<Timestamp>,
    pub expires_at: Timestamp,
    pub consumed_at: Option<Timestamp>,
    pub connection_id: Option<Uuid>,
    pub created_at: Timestamp,
    pub project_ids: Option<Json<Vec<Uuid>>>,
    pub granted_by: Option<Uuid>,
}
