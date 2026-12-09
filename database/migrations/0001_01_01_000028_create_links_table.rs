use laravel::db::{self, AnyTransaction};

const LINK_INDEXES: [&str; 5] = [
    "CREATE INDEX links_source_page_id_index ON links (source_page_id) WHERE source_page_id IS NOT NULL",
    "CREATE INDEX links_source_issue_id_index ON links (source_issue_id) WHERE source_issue_id IS NOT NULL",
    "CREATE INDEX links_source_comment_id_index ON links (source_comment_id) WHERE source_comment_id IS NOT NULL",
    "CREATE INDEX links_target_page_id_index ON links (target_page_id) WHERE target_page_id IS NOT NULL",
    "CREATE INDEX links_target_issue_id_index ON links (target_issue_id) WHERE target_issue_id IS NOT NULL",
];

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("links", |table| {
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table
                .foreign_uuid("source_page_id")
                .nullable()
                .references("pages")
                .cascade_on_delete();
            table
                .foreign_uuid("source_issue_id")
                .nullable()
                .references("issues")
                .cascade_on_delete();
            table
                .foreign_uuid("source_comment_id")
                .nullable()
                .references("comments")
                .cascade_on_delete();
            table
                .foreign_uuid("target_page_id")
                .nullable()
                .references("pages")
                .cascade_on_delete();
            table
                .foreign_uuid("target_issue_id")
                .nullable()
                .references("issues")
                .cascade_on_delete();
            table.check(
                "links_source_check",
                db::raw!("num_nonnulls(source_page_id, source_issue_id, source_comment_id) = 1"),
            );
            table.check(
                "links_target_check",
                db::raw!("num_nonnulls(target_page_id, target_issue_id) = 1"),
            );
        })
        .await?;

    for index in LINK_INDEXES {
        tx.query(index).statement().await?;
    }

    tx.query(include_str!("../backfills/links.sql")).statement().await?;

    Ok(())
}
