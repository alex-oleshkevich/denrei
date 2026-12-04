use laravel::schedule::{self, Schedule};

mod serve;
mod user_password;

pub use serve::Serve;

#[schedule::tasks]
fn schedule(_schedule: &mut Schedule) {}
