use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::http::Created;
use laravel::model::create;
use laravel::prelude::*;
use laravel::validation::InvalidInput;

use crate::http::handlers::sessions::UserView;
use crate::models::{ERASED_EMAIL_DOMAIN, User};
use crate::rules::NoHiddenCharacters;

#[laravel::input]
#[validate(anyone)]
pub struct NewUser {
    // 100 is the users table's own limit on names.
    #[validate(required, max_length(100), NoHiddenCharacters)]
    name: String,
    // The users table only accepts lowercase emails, so the form lowercases before `unique` looks.
    #[transform(lowercase)]
    #[validate(required, email, max_length(255), unique(User::email))]
    email: String,
    #[validate(required, password)]
    password: Password,
}

pub async fn store(auth: Auth<User>, Valid(form): Valid<NewUser>) -> laravel::Result<Created<UserView>> {
    // Whoever holds the address that an erased account gets would block that person's deletion.
    if form.email.ends_with(ERASED_EMAIL_DOMAIN) {
        return Err(InvalidInput::new()
            .with("email", "The email address is not allowed.")
            .into());
    }

    let user = create!(User {
        name: &form.name,
        email: &form.email,
        password: &form.password,
    })
    .await?;

    auth.login(&user).await?;

    Ok(Created(UserView::from(&user)))
}
