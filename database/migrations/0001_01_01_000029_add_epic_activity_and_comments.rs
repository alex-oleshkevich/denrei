use laravel::db::{self, AnyTransaction};

const ACTIVITY_STATEMENTS: [&str; 4] = [
    "ALTER TABLE activity ADD COLUMN epic_id uuid NULL REFERENCES epics (id) ON DELETE CASCADE",
    "ALTER TABLE activity ADD CONSTRAINT activity_subject_check CHECK (num_nonnulls(issue_id, epic_id) = 1) NOT VALID",
    "ALTER TABLE activity VALIDATE CONSTRAINT activity_subject_check",
    "CREATE INDEX activity_epic_feed_index ON activity (epic_id, created_at, id) WHERE epic_id IS NOT NULL",
];

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    for statement in ACTIVITY_STATEMENTS {
        tx.query(statement).statement().await?;
    }

    tx.schema()
        .create("epic_comments", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.foreign_uuid("epic_id").references("epics").cascade_on_delete();
            table.foreign_uuid("author_id").references("users");
            table.text("body");
            table.timestamp("created_at");
            table.timestamp("updated_at");
            table.index(["epic_id", "created_at"]);
            table.check("epic_comments_body_check", db::raw!("char_length(body) between 1 and 100000"));
        })
        .await
}
