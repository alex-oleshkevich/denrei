use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("acceptance_criteria", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.foreign_uuid("issue_id").references("issues").cascade_on_delete();
            table.integer("position");
            table.text("text");
            table.text("status").default("open");
            table.timestamps();
            table.index(["issue_id", "position"]);
            table.check("acceptance_criteria_position_check", db::raw!("position >= 0"));
            table.check(
                "acceptance_criteria_text_check",
                db::raw!("char_length(text) between 1 and 500"),
            );
            table.check(
                "acceptance_criteria_status_check",
                db::raw!("status in ('open', 'passed', 'failed')"),
            );
        })
        .await
}
