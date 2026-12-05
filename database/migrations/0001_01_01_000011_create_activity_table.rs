use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("activity", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table
                .foreign_uuid("issue_id")
                .nullable()
                .references("issues")
                .cascade_on_delete();
            table.foreign_uuid("actor_id").references("users");
            table.foreign_uuid("on_behalf_of").nullable().references("users");
            table.text("kind");
            table.jsonb("data").default(db::raw!("'{{}}'::jsonb"));
            table.timestamp("created_at");
            table.check("activity_on_behalf_of_check", db::raw!("on_behalf_of <> actor_id"));
            table.check("activity_kind_check", db::raw!("char_length(kind) between 1 and 64"));
            table.check("activity_data_check", db::raw!("jsonb_typeof(data) = 'object'"));
        })
        .await?;

    tx.query("CREATE INDEX activity_issue_feed_index ON activity (issue_id, created_at, id) WHERE issue_id IS NOT NULL")
        .statement()
        .await?;

    Ok(())
}
