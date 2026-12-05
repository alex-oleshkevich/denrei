use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("issues", |table| {
            table.uuid("id").primary();
            table.uuid("workspace_id");
            table.uuid("project_id");
            table.integer("number");
            table.text("type");
            table.text("title");
            table.text("description").default("");
            table.uuid("status_id");
            table.small_integer("priority").default(0);
            table.foreign_uuid("assignee_id").nullable().references("users");
            table.foreign_uuid("reporter_id").references("users");
            table.uuid("parent_id").nullable();
            table.timestamp("created_at");
            table.timestamp("updated_at");
            table
                .foreign(["workspace_id", "project_id"])
                .references("projects", ["workspace_id", "id"])
                .cascade_on_delete();
            table
                .foreign(["project_id", "status_id"])
                .references("statuses", ["project_id", "id"])
                .no_action_on_delete()
                .deferrable();
            table.foreign(["parent_id"]).references("issues", ["id"]).null_on_delete();
            table.unique(["project_id", "number"]);
            table.check("issues_number_check", db::raw!("number > 0"));
            table.check("issues_type_check", db::raw!("type in ('bug', 'task')"));
            table.check("issues_title_check", db::raw!("char_length(title) between 1 and 255"));
            table.check("issues_description_check", db::raw!("char_length(description) <= 100000"));
            table.check("issues_priority_check", db::raw!("priority between 0 and 4"));
            table.check("issues_parent_check", db::raw!("parent_id <> id"));
        })
        .await?;

    tx.query("CREATE INDEX issues_parent_id_index ON issues (parent_id) WHERE parent_id IS NOT NULL")
        .statement()
        .await?;

    Ok(())
}
