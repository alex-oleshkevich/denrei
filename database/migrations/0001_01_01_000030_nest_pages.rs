use laravel::db::AnyTransaction;

const STATEMENTS: [&str; 11] = [
    "ALTER TABLE pages ADD COLUMN parent_id uuid NULL",
    "ALTER TABLE pages ADD COLUMN sort_order double precision NOT NULL DEFAULT 0",
    "DELETE FROM pages p WHERE p.is_index AND p.body = '' AND p.icon IS NULL AND p.title IN ('Overview', 'Index') \
     AND p.version = 1 \
     AND NOT EXISTS (SELECT 1 FROM links l WHERE l.target_page_id = p.id) \
     AND NOT EXISTS (SELECT 1 FROM epic_pages ep WHERE ep.page_id = p.id)",
    "UPDATE pages SET sort_order = ordered.position \
     FROM (SELECT id, row_number() OVER (PARTITION BY workspace_id, project_id ORDER BY is_index DESC, created_at, id) \
                  AS position FROM pages) ordered \
     WHERE pages.id = ordered.id",
    "ALTER TABLE pages DROP CONSTRAINT pages_index_check",
    "DROP INDEX pages_index_page_unique",
    "ALTER TABLE pages DROP COLUMN is_index",
    "ALTER TABLE pages ADD CONSTRAINT pages_workspace_id_id_unique UNIQUE (workspace_id, id)",
    "ALTER TABLE pages ADD CONSTRAINT pages_parent_foreign FOREIGN KEY (workspace_id, parent_id) \
     REFERENCES pages (workspace_id, id) ON DELETE CASCADE",
    "ALTER TABLE pages ADD CONSTRAINT pages_parent_check CHECK (parent_id IS NULL OR parent_id <> id)",
    "CREATE INDEX pages_parent_id_index ON pages (parent_id) WHERE parent_id IS NOT NULL",
];

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    for statement in STATEMENTS {
        tx.query(statement).statement().await?;
    }

    Ok(())
}
