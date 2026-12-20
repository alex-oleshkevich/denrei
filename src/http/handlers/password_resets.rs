use laravel::auth::{Auth, Passwords};
use laravel::hash::Password;
use laravel::prelude::*;
use laravel::validation::InvalidInput;
use serde_json::{Value, json};

use crate::http::handlers::spa;
use crate::models::{User, UserKind};

#[laravel::input]
#[validate(anyone)]
pub struct ForgotPassword {
    #[transform(lowercase)]
    #[validate(required, email)]
    email: String,
}

#[laravel::input]
#[validate(anyone)]
pub struct ResetPassword {
    #[validate(required)]
    token: String,
    #[transform(lowercase)]
    #[validate(required, email)]
    email: String,
    #[validate(required, password, confirmed)]
    password: Password,
}

pub async fn create(passwords: Passwords<User>, Valid(form): Valid<ForgotPassword>) -> laravel::Result<Json<Value>> {
    if User::query()
        .filter(User::email.eq(form.email.as_str()) & User::kind.eq(UserKind::Human))
        .exists()
        .await?
    {
        passwords.send_reset_link(&form.email).await?;
    }

    Ok(Json(
        json!({ "message": "If that email has an account, we've sent it a reset link." }),
    ))
}

/// The token is in the path, so the page sends no `Referer`, or a request or link from the page could carry it.
#[laravel::auth::page(reset_password)]
pub async fn show(request: Request) -> laravel::Result<Response> {
    Ok(spa::show(request).await?.with_header("referrer-policy", "no-referrer"))
}

pub async fn update(
    passwords: Passwords<User>,
    auth: Auth<User>,
    Valid(form): Valid<ResetPassword>,
) -> laravel::Result<Json<Value>> {
    if !User::query()
        .filter(User::email.eq(form.email.as_str()) & User::kind.eq(UserKind::Human))
        .exists()
        .await?
    {
        return Err(InvalidInput::new()
            .with("email", "This password reset token is invalid.")
            .into());
    }

    let user = passwords.reset(&form.email, &form.token, &form.password).await?;

    auth.login(&user).await?;

    Ok(Json(json!({ "message": "Your password has been reset." })))
}
