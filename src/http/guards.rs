use laravel::auth::RequestGuard;
use laravel::container::singleton;
use laravel::model::create;
use laravel::prelude::*;

use crate::config::auth::{Auth, AuthMode};
use crate::config::clerk::Clerk;
use crate::http::clerk;
use crate::models::User;

const LOCAL_OWNER_EMAIL: &str = "owner@localhost";
const LOCAL_OWNER_NAME: &str = "Owner";

/// The guard of the SPA's endpoints: the local owner in none mode, the framework's session guard in password mode,
/// and the Clerk session token (`Authorization: Bearer`) in clerk mode. The `__session` cookie is not read: the web
/// group's cookie encryption would reject Clerk's unencrypted one.
#[singleton]
pub struct AppGuard;

impl RequestGuard for AppGuard {
    type User = User;

    async fn user(&self, request: &Request) -> laravel::Result<Option<User>> {
        match laravel::config().section::<Auth>().mode {
            AuthMode::None => {}
            // `Authenticate::via` has not stored a user yet, so this asks the session guard.
            AuthMode::Password => return request.user().await,
            AuthMode::Clerk => {
                return match request.bearer_token() {
                    Some(token) => {
                        let config = laravel::config();
                        clerk::user(token, config.section::<Clerk>(), &config.app.url).await
                    }
                    None => Ok(None),
                };
            }
        }

        // The unique email makes two first requests end with one row...
        let owner = User::first_or_create(
            User::email.eq(LOCAL_OWNER_EMAIL),
            create!(User {
                name: LOCAL_OWNER_NAME,
                ..
            }),
        )
        .await?;

        Ok(Some(owner))
    }
}
