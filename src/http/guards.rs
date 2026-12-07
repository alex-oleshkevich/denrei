use laravel::auth::RequestGuard;
use laravel::container::singleton;
use laravel::model::create;
use laravel::prelude::*;

use crate::actions::connections::TOKEN_PREFIX;
use crate::config::auth::{Auth, AuthMode};
use crate::config::clerk::Clerk;
use crate::http::clerk;
use crate::http::principal::Principal;
use crate::models::User;

const LOCAL_OWNER_EMAIL: &str = "owner@localhost";
const LOCAL_OWNER_NAME: &str = "Owner";

/// The `__session` cookie is not read: the web group's cookie encryption would reject Clerk's unencrypted one.
#[singleton]
pub struct AppGuard;

impl RequestGuard for AppGuard {
    type User = User;

    async fn user(&self, request: &Request) -> laravel::Result<Option<User>> {
        if let Some(principal) = request.extension::<Principal>() {
            return Ok(Some(principal.user.clone()));
        }

        if request
            .bearer_token()
            .is_some_and(|token| token.starts_with(TOKEN_PREFIX))
        {
            return Ok(None);
        }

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

        // The unique email makes two first requests end with one row.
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
