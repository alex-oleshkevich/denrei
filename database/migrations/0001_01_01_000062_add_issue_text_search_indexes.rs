use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("issues", |table| {
            table
                .full_text(["title", "description"])
                .language("simple")
                .name("issues_search_index");
        })
        .await?;
    tx.schema()
        .alter("comments", |table| {
            table
                .full_text(["body"])
                .language("simple")
                .name("comments_search_index");
        })
        .await
}
