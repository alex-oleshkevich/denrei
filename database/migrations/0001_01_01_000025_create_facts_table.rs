use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("facts", |table| {
            table.uuid("id").primary();
            table.uuid("workspace_id");
            table.uuid("project_id");
            table.text("kind");
            table.text("text");
            table.boolean("is_pinned").default(false);
            table.foreign_uuid("author_id").references("users");
            table
                .foreign_uuid("source_issue_id")
                .nullable()
                .references("issues")
                .null_on_delete();
            table
                .foreign_uuid("source_comment_id")
                .nullable()
                .references("comments")
                .null_on_delete();
            table
                .foreign_uuid("source_epic_id")
                .nullable()
                .references("epics")
                .null_on_delete();
            table.uuid("superseded_by").nullable();
            table.timestamp("created_at");
            table.timestamp("updated_at");
            table
                .foreign(["workspace_id", "project_id"])
                .references("projects", ["workspace_id", "id"])
                .cascade_on_delete();
            table.unique(["project_id", "id"]);
            table.check(
                "facts_kind_check",
                db::raw!("kind in ('decision', 'constraint', 'user', 'metric', 'risk', 'question')"),
            );
            table.check("facts_text_check", db::raw!("char_length(text) between 1 and 2000"));
            table.check(
                "facts_source_check",
                db::raw!("num_nonnulls(source_issue_id, source_comment_id, source_epic_id) <= 1"),
            );
            table.check(
                "facts_superseded_by_check",
                db::raw!("superseded_by is null or superseded_by <> id"),
            );
        })
        .await?;

    tx.query(
        "ALTER TABLE facts ADD FOREIGN KEY (project_id, superseded_by) REFERENCES facts (project_id, id) \
         ON DELETE SET NULL (superseded_by)",
    )
    .statement()
    .await?;

    tx.query("CREATE INDEX facts_project_id_created_at_index ON facts (project_id, created_at DESC)")
        .statement()
        .await?;

    Ok(())
}
