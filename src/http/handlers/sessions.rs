use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::http::NoContent;
use laravel::prelude::*;
use laravel::rate_limit::{self, Limit};
use laravel::str::Uuid;
use laravel::validation::ValidRequest;
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::models::User;

/// Failed sign-ins allowed per minute for one email from one client. The 6th gets a 429.
const FAILED_LOGINS_PER_MINUTE: u32 = 5;

/// The signed-in user as the SPA sees them; workspaces come from `/api/me`.
#[derive(Serialize)]
pub struct UserView {
    user_id: Uuid,
    name: String,
    email: String,
}

impl From<&User> for UserView {
    fn from(user: &User) -> Self {
        Self {
            user_id: user.id,
            name: user.name.clone(),
            email: user.email.clone(),
        }
    }
}

#[laravel::input]
#[validate(anyone)]
pub struct Login {
    #[transform(lowercase)]
    #[validate(required, email)]
    email: String,
    #[validate(required)]
    password: Password,
}

pub async fn store(auth: Auth<User>, input: ValidRequest<Login>) -> laravel::Result<Json<UserView>> {
    let limit = Limit::per_minute(FAILED_LOGINS_PER_MINUTE);
    // Cache keys reach traces as written, so the key holds a digest of the email, never the email.
    let email_digest: String = Sha256::digest(input.email.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    let key = format!("login:{email_digest}|{}", input.request().ip());

    rate_limit::check(&key, limit).await??;

    // Only failures count, so a user who knows their password is never locked out by others' typos.
    let user = match auth.attempt(&input.email, &input.password).await {
        Ok(user) => user,
        Err(error) => {
            rate_limit::hit(&key, limit).await?;
            return Err(error);
        }
    };

    rate_limit::clear(&key).await?;

    Ok(Json(UserView::from(&user)))
}

pub async fn destroy(auth: Auth<User>) -> laravel::Result<NoContent> {
    auth.logout().await?;

    Ok(NoContent)
}
