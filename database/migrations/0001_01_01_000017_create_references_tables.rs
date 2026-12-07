use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("references", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table
                .foreign_uuid("file_id")
                .nullable()
                .references("files")
                .cascade_on_delete();
            table.text("url").nullable();
            table.text("name");
            table.text("kind");
            table.text("summary").default("");
            table.foreign_uuid("added_by").references("users");
            table.timestamp("created_at");
            table.timestamp("updated_at");
            table.index(["file_id"]);
            table.index(["workspace_id"]);
            table.check("references_source_check", db::raw!("num_nonnulls(file_id, url) = 1"));
            table.check("references_url_check", db::raw!("char_length(url) <= 2048"));
            table.check("references_name_check", db::raw!("char_length(name) between 1 and 255"));
            table.check(
                "references_kind_check",
                db::raw!("kind in ('image', 'pdf', 'video', 'html', 'link', 'file')"),
            );
            table.check("references_summary_check", db::raw!("char_length(summary) <= 1000"));
        })
        .await?;

    tx.schema()
        .create("reference_targets", |table| {
            table
                .foreign_uuid("reference_id")
                .references("references")
                .cascade_on_delete();
            table
                .foreign_uuid("issue_id")
                .nullable()
                .references("issues")
                .cascade_on_delete();
            table
                .foreign_uuid("project_id")
                .nullable()
                .references("projects")
                .cascade_on_delete();
            table.timestamp("created_at");
            table.index(["reference_id"]);
            table.index(["issue_id"]);
            table.check(
                "reference_targets_target_check",
                db::raw!("num_nonnulls(issue_id, project_id) = 1"),
            );
        })
        .await?;

    tx.query(
        "CREATE UNIQUE INDEX reference_targets_issue_unique ON reference_targets (reference_id, issue_id) WHERE issue_id IS NOT NULL",
    )
    .statement()
    .await?;
    tx.query(
        "CREATE UNIQUE INDEX reference_targets_project_unique ON reference_targets (reference_id, project_id) WHERE project_id IS NOT NULL",
    )
    .statement()
    .await?;

    Ok(())
}
