use laravel::db::Condition;
use laravel::model::model;
use laravel::prelude::*;
use laravel::str::{self, Uuid};
use laravel::time::Timestamp;
use sha2::{Digest, Sha256};

const TOKEN_LENGTH: usize = 43;
pub const INVITATION_DAYS: i64 = 7;

#[model]
pub struct WorkspaceInvitation {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub email: String,
    pub role: String,
    #[serde(skip)]
    pub token_hash: String,
    pub invited_by: Uuid,
    pub created_at: Timestamp,
    pub expires_at: Timestamp,
    pub accepted_at: Option<Timestamp>,
    pub revoked_at: Option<Timestamp>,
}

impl WorkspaceInvitation {
    pub fn new_token() -> String {
        str::random(TOKEN_LENGTH)
    }

    pub fn hash_token(token: &str) -> String {
        Sha256::digest(token.as_bytes())
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect()
    }

    pub fn new_expiry() -> Timestamp {
        laravel::now().plus(INVITATION_DAYS.days()).timestamp()
    }

    pub fn is_unanswered() -> Condition {
        Self::accepted_at.is_null() & Self::revoked_at.is_null()
    }

    pub fn is_pending() -> Condition {
        Self::is_unanswered() & Self::expires_at.gt(laravel::now().timestamp())
    }
}
