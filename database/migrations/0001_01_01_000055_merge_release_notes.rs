use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    // Room for both full texts and the heading, so the merge comes after this.
    tx.schema()
        .alter("releases", |table| {
            table.drop_check("releases_release_notes_check");
            table.check(
                "releases_release_notes_check",
                db::raw!("char_length(release_notes) <= 200100"),
            );
        })
        .await?;

    tx.query(
        r"UPDATE releases SET release_notes = CASE
              WHEN release_notes ~ '\S' THEN release_notes || E'\n\n## Team notes\n\n' || notes
              ELSE notes
          END
          WHERE notes ~ '\S'",
    )
    .unprepared()
    .await?;

    tx.schema()
        .alter("releases", |table| {
            table.drop_check("releases_notes_check");
            table.drop_column("notes");
        })
        .await
}
