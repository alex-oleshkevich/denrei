use laravel::console::{Console, command};
use laravel::model::update;

use crate::models::{User, UserKind};

const NO_SUCH_USER_EXIT_CODE: u8 = 1;

/// Set a user's password, for password mode when no reset email can be sent.
#[command("user:password")]
pub async fn user_password(
    /// The email of the user.
    email: String,
    console: &mut Console,
) -> laravel::Result<u8> {
    let Some(mut user) = User::first_where(User::email.eq(email.trim().to_lowercase())).await? else {
        console.error(format!("No user has the email `{email}`."));

        return Ok(NO_SUCH_USER_EXIT_CODE);
    };

    if user.kind == UserKind::Agent {
        console.error("Agents cannot sign in, so they have no password.");

        return Ok(NO_SUCH_USER_EXIT_CODE);
    }

    let password = console.password("New password").required(true).await?;

    update!(user { password: &password }).await?;

    console.success("Password updated.");

    Ok(0)
}
