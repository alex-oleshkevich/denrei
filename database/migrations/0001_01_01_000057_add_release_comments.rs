use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("comments", |table| {
            table.uuid("issue_id").nullable().change();
            table
                .foreign_uuid("release_id")
                .nullable()
                .references("releases")
                .cascade_on_delete();
            table.check(
                "comments_subject_check",
                db::raw!("num_nonnulls(issue_id, release_id) = 1"),
            );
        })
        .await?;

    tx.query(
        "CREATE INDEX comments_release_id_index ON comments (release_id, created_at, id) WHERE release_id IS NOT NULL",
    )
    .statement()
    .await?;

    Ok(())
}
