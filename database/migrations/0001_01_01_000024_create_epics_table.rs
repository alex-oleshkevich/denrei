use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("epics", |table| {
            table.uuid("id").primary();
            table.uuid("workspace_id");
            table.uuid("project_id");
            table.text("title");
            table.text("description").default("");
            table
                .foreign_uuid("lead_id")
                .nullable()
                .references("users")
                .null_on_delete();
            table.date("start_date").nullable();
            table.date("target_date").nullable();
            table.text("hue");
            table.timestamp("created_at");
            table.timestamp("updated_at");
            table
                .foreign(["workspace_id", "project_id"])
                .references("projects", ["workspace_id", "id"])
                .cascade_on_delete();
            table.unique(["project_id", "id"]);
            table.check("epics_title_check", db::raw!("char_length(title) between 1 and 255"));
            table.check("epics_description_check", db::raw!("char_length(description) <= 100000"));
            table.check(
                "epics_hue_check",
                db::raw!("hue in ('red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink')"),
            );
            table.check(
                "epics_dates_check",
                db::raw!("start_date is null or target_date is null or start_date <= target_date"),
            );
        })
        .await?;

    tx.schema()
        .alter("issues", |table| {
            table.uuid("epic_id").nullable();
        })
        .await?;

    tx.query(
        "ALTER TABLE issues ADD FOREIGN KEY (project_id, epic_id) REFERENCES epics (project_id, id) \
         ON DELETE SET NULL (epic_id)",
    )
    .statement()
    .await?;

    tx.query("CREATE INDEX issues_epic_id_index ON issues (epic_id) WHERE epic_id IS NOT NULL")
        .statement()
        .await?;

    Ok(())
}
