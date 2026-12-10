use laravel::db::AnyTransaction;

const STATEMENTS: [&str; 5] = [
    "ALTER TABLE links ADD COLUMN source_epic_id uuid NULL REFERENCES epics (id) ON DELETE CASCADE",
    "ALTER TABLE links DROP CONSTRAINT links_source_check",
    "ALTER TABLE links ADD CONSTRAINT links_source_check \
     CHECK (num_nonnulls(source_page_id, source_issue_id, source_comment_id, source_epic_id) = 1)",
    "CREATE INDEX links_source_epic_id_index ON links (source_epic_id) WHERE source_epic_id IS NOT NULL",
    include_str!("../backfills/epic_links.sql"),
];

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    for statement in STATEMENTS {
        tx.query(statement).statement().await?;
    }

    Ok(())
}
