use laravel::auth::{Authenticatable, RememberToken};
use laravel::hash::PasswordHash;
use laravel::mail::Address;
use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum UserKind {
    Human,
    Agent,
    Service,
}

#[model]
#[derive(Authenticatable)]
pub struct User {
    pub id: Uuid,
    pub name: String,
    pub email: String,
    pub email_verified_at: Option<Timestamp>,
    #[serde(skip)]
    pub password: Option<PasswordHash>,
    #[serde(skip)]
    pub remember_token: Option<RememberToken>,
    pub external_id: Option<String>,
    #[default]
    pub kind: UserKind,
    #[default]
    pub email_on_agent_stop: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

pub const ERASED_EMAIL_DOMAIN: &str = "@deleted.invalid";

impl User {
    pub fn erased_email(user_id: Uuid) -> String {
        format!("{user_id}{ERASED_EMAIL_DOMAIN}")
    }

    pub fn is_erased(&self) -> bool {
        self.email == Self::erased_email(self.id)
    }
}

#[factory(User)]
pub struct UserFactory;

impl UserFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<User> {
        create!(User {
            name: fake.name(),
            email: fake.unique().email(),
            email_verified_at: laravel::now(),
            password: "password",
        })
    }

    pub fn unverified(self) -> Self {
        self.state(|user, _| user.email_verified_at(None::<Timestamp>))
    }
}

/// The framework's `Passwords::send_reset_link` needs this to address the reset email.
impl From<&User> for Address {
    fn from(user: &User) -> Self {
        Address::new(&user.email).with_name(&user.name)
    }
}
