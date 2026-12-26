use laravel::db::Transaction;

const ACTIVITY_STATEMENTS: [&str; 5] = [
    "ALTER TABLE activity ADD COLUMN page_id uuid NULL REFERENCES pages (id) ON DELETE CASCADE",
    "ALTER TABLE activity DROP CONSTRAINT activity_subject_check",
    "ALTER TABLE activity ADD CONSTRAINT activity_subject_check \
     CHECK (num_nonnulls(issue_id, epic_id, release_id, page_id) = 1) NOT VALID",
    "ALTER TABLE activity VALIDATE CONSTRAINT activity_subject_check",
    "CREATE INDEX activity_page_feed_index ON activity (page_id, created_at, id) WHERE page_id IS NOT NULL",
];

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    for statement in ACTIVITY_STATEMENTS {
        tx.query(statement).statement().await?;
    }

    Ok(())
}
