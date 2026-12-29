use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("overviews", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table
                .foreign_uuid("project_id")
                .nullable()
                .references("projects")
                .cascade_on_delete();
            table.foreign_uuid("loop_id").nullable().references("loops").null_on_delete();
            table.foreign_uuid("author_id").nullable().references("users");
            table.text("title").nullable();
            table.jsonb("blocks").default(db::raw!("'[]'::jsonb"));
            table.timestamp("written_at").nullable();
            table.timestamps();
            table.check("overviews_title_check", db::raw!("char_length(title) between 1 and 256"));
            table.check(
                "overviews_blocks_check",
                db::raw!("jsonb_typeof(blocks) = 'array' AND octet_length(blocks::text) <= 65536"),
            );
        })
        .await?;

    tx.query(
        "CREATE UNIQUE INDEX overviews_workspace_id_project_id_unique ON overviews (workspace_id, project_id) \
         NULLS NOT DISTINCT",
    )
    .statement()
    .await?;

    Ok(())
}
