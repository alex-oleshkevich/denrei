use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::http::Created;
use laravel::model::create;
use laravel::prelude::*;

use crate::http::handlers::sessions::UserView;
use crate::models::User;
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

/// Creates the account and signs it in. The route exists only while sign-up is open. The workspace comes next, from POST /api/workspaces.
pub async fn store(auth: Auth<User>, Valid(form): Valid<NewUser>) -> laravel::Result<Created<UserView>> {
    let user = create!(User {
        name: &form.name,
        email: &form.email,
        password: &form.password,
    })
    .await?;

    auth.login(&user).await?;

    Ok(Created(UserView::from(&user)))
}
