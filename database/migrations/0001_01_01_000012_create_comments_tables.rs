use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("comments", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.foreign_uuid("issue_id").references("issues").cascade_on_delete();
            table
                .foreign_uuid("parent_id")
                .nullable()
                .references("comments")
                .cascade_on_delete();
            table.foreign_uuid("author_id").references("users");
            table.text("body");
            table.timestamp("created_at");
            table.timestamp("updated_at");
            table.index(["issue_id", "created_at"]);
            table.check("comments_body_check", db::raw!("char_length(body) between 1 and 100000"));
        })
        .await?;

    tx.query("CREATE INDEX comments_parent_id_index ON comments (parent_id) WHERE parent_id IS NOT NULL")
        .statement()
        .await?;

    tx.schema()
        .create("comment_reactions", |table| {
            table.foreign_uuid("comment_id").references("comments").cascade_on_delete();
            table.foreign_uuid("user_id").references("users");
            table.text("emoji");
            table.timestamp("created_at");
            table.primary(["comment_id", "user_id", "emoji"]);
            table.check(
                "comment_reactions_emoji_check",
                db::raw!("char_length(emoji) between 1 and 32"),
            );
        })
        .await?;

    Ok(())
}
