use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("labels", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.uuid("project_id").nullable();
            table.text("name");
            table.text("hue");
            table.text("group_name").nullable();
            table.text("description").default("");
            table.timestamp("archived_at").nullable();
            table.timestamp("created_at");
            table.timestamp("updated_at");
            table
                .foreign(["workspace_id", "project_id"])
                .references("projects", ["workspace_id", "id"])
                .cascade_on_delete();
            table.check("labels_name_check", db::raw!("char_length(name) between 1 and 64"));
            table.check(
                "labels_hue_check",
                db::raw!("hue in ('red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink')"),
            );
            table.check(
                "labels_group_name_check",
                db::raw!("char_length(group_name) between 1 and 64"),
            );
            table.check("labels_description_check", db::raw!("char_length(description) <= 1000"));
        })
        .await?;

    tx.query("CREATE UNIQUE INDEX labels_workspace_name_unique ON labels (workspace_id, lower(name)) WHERE project_id IS NULL")
        .statement()
        .await?;
    tx.query("CREATE UNIQUE INDEX labels_project_name_unique ON labels (project_id, lower(name)) WHERE project_id IS NOT NULL")
        .statement()
        .await?;

    tx.schema()
        .create("issue_labels", |table| {
            table.foreign_uuid("issue_id").references("issues").cascade_on_delete();
            table.foreign_uuid("label_id").references("labels").cascade_on_delete();
            table.primary(["issue_id", "label_id"]);
            table.index(["label_id"]);
        })
        .await?;

    Ok(())
}
