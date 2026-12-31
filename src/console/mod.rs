use laravel::schedule::{self, Schedule};

use crate::actions::agent_sessions::close_idle_sessions;
use crate::actions::files::sweep_files;
use crate::actions::issues::purge_deleted_issues;
use crate::actions::loops::run_due_loops;
use crate::actions::mcp_oauth::queue_expiring_mcp_tokens;
use crate::actions::mcp_servers::queue_mcp_server_listings;
use crate::actions::oauth::sweep_oauth;
use crate::actions::pages::{delete_stale_page_documents, discard_blank_pages, purge_trashed_pages};
use crate::actions::plans::replies::purge_plan_changes;
use crate::actions::trash::purge_trash;
use crate::actions::webhook_deliveries::{delete_old_deliveries, requeue_lost_deliveries};
use crate::actions::workspaces::purge_deleted_workspaces;
use crate::jobs::assistant::recover_interrupted_turns;

pub mod serve;
mod user_password;

pub use serve::Serve;

#[schedule::tasks]
fn schedule(schedule: &mut Schedule) {
    schedule.call(purge_deleted_issues).daily();
    schedule.call(purge_trashed_pages).daily();
    schedule.call(delete_stale_page_documents).daily();
    schedule.call(purge_trash).daily();
    schedule.call(purge_deleted_workspaces).daily();
    schedule.call(purge_plan_changes).daily();
    schedule.call(queue_mcp_server_listings).daily();
    schedule.call(delete_old_deliveries).daily();
    schedule.call(queue_expiring_mcp_tokens).every_minute();
    schedule.call(sweep_files).hourly();
    schedule.call(discard_blank_pages).hourly();
    schedule.call(sweep_oauth).hourly();
    schedule.call(close_idle_sessions).every_ten_minutes();
    schedule.call(recover_interrupted_turns).every_minute();
    schedule.call(run_due_loops).every_minute();
    schedule.call(requeue_lost_deliveries).every_minute();
}
