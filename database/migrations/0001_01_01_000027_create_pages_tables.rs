use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("pages", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.uuid("project_id").nullable();
            table.boolean("is_index").default(false);
            table.text("title");
            table.text("icon").nullable();
            table.text("body").default("");
            table.integer("version").default(1);
            table.boolean("discardable").default(false);
            table.foreign_uuid("author_id").references("users");
            table.timestamp("deleted_at").nullable();
            table.timestamp("created_at");
            table.timestamp("updated_at");
            table
                .foreign(["workspace_id", "project_id"])
                .references("projects", ["workspace_id", "id"])
                .cascade_on_delete();
            table.check("pages_title_check", db::raw!("char_length(title) between 1 and 255"));
            table.check("pages_icon_check", db::raw!("char_length(icon) between 1 and 16"));
            table.check("pages_body_check", db::raw!("char_length(body) <= 100000"));
            table.check("pages_version_check", db::raw!("version >= 1"));
            table.check(
                "pages_index_check",
                db::raw!("not is_index or (deleted_at is null and not discardable)"),
            );
        })
        .await?;

    tx.query(
        "CREATE UNIQUE INDEX pages_index_page_unique ON pages (workspace_id, project_id) NULLS NOT DISTINCT \
         WHERE is_index",
    )
    .statement()
    .await?;
    tx.query(
        "CREATE INDEX pages_home_index ON pages (workspace_id, project_id, updated_at DESC) \
         WHERE deleted_at IS NULL",
    )
    .statement()
    .await?;
    tx.query("CREATE INDEX pages_deleted_at_index ON pages (deleted_at) WHERE deleted_at IS NOT NULL")
        .statement()
        .await?;
    tx.query("CREATE INDEX pages_discardable_index ON pages (created_at) WHERE discardable")
        .statement()
        .await?;
    tx.query(
        "CREATE INDEX pages_search_index ON pages USING gin ((setweight(to_tsvector('simple', title), 'A') \
         || setweight(to_tsvector('simple', body), 'B')))",
    )
    .statement()
    .await?;

    tx.schema()
        .create("page_favorites", |table| {
            table.foreign_uuid("user_id").references("users").cascade_on_delete();
            table.foreign_uuid("page_id").references("pages").cascade_on_delete();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.timestamp("created_at");
            table.primary(["user_id", "page_id"]);
        })
        .await?;

    tx.schema()
        .create("epic_pages", |table| {
            table.foreign_uuid("epic_id").references("epics").cascade_on_delete();
            table.foreign_uuid("page_id").references("pages").cascade_on_delete();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.timestamp("created_at");
            table.primary(["epic_id", "page_id"]);
            table.index(["page_id"]);
        })
        .await?;

    tx.schema()
        .alter("files", |table| {
            table
                .foreign_uuid("page_id")
                .nullable()
                .references("pages")
                .null_on_delete();
        })
        .await?;

    tx.query("CREATE INDEX files_page_id_index ON files (page_id) WHERE page_id IS NOT NULL")
        .statement()
        .await?;

    Ok(())
}
