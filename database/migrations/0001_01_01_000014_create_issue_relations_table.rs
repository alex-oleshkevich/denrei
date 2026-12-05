use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("issue_relations", |table| {
            table.foreign_uuid("issue_id").references("issues").cascade_on_delete();
            table
                .foreign_uuid("related_issue_id")
                .references("issues")
                .cascade_on_delete();
            table.text("kind");
            table.timestamp("created_at");
            table.primary(["issue_id", "related_issue_id", "kind"]);
            table.index(["related_issue_id"]);
            table.check(
                "issue_relations_kind_check",
                db::raw!("kind in ('blocks', 'related', 'duplicate')"),
            );
            table.check("issue_relations_self_check", db::raw!("issue_id <> related_issue_id"));
        })
        .await?;

    Ok(())
}
