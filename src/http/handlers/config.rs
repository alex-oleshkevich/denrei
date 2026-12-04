use laravel::config::Section;
use laravel::prelude::*;
use serde_json::{Value, json};

use crate::config::auth::{Auth, AuthMode};
use crate::config::clerk::Clerk;

pub async fn show(auth: Section<Auth>, clerk: Section<Clerk>) -> Json<Value> {
    let clerk_publishable_key = (auth.mode == AuthMode::Clerk).then(|| clerk.publishable_key.clone());

    Json(json!({
        "auth_mode": auth.mode,
        "signup_open": auth.signup_open(),
        "clerk_publishable_key": clerk_publishable_key,
    }))
}
