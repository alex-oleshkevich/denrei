use laravel::schedule::{self, Schedule};

pub mod serve;
mod user_password;

pub use serve::Serve;

#[schedule::tasks]
fn schedule(_schedule: &mut Schedule) {}
