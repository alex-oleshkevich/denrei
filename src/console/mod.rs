use laravel::schedule::{self, Schedule};

use crate::actions::files::sweep_files;
use crate::actions::issues::purge_deleted_issues;
use crate::actions::oauth::sweep_oauth;

pub mod serve;
mod user_password;

pub use serve::Serve;

#[schedule::tasks]
fn schedule(schedule: &mut Schedule) {
    schedule.call(purge_deleted_issues).daily();
    schedule.call(sweep_files).hourly();
    schedule.call(sweep_oauth).hourly();
}
