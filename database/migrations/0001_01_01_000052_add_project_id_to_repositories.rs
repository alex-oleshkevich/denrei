use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("repositories", |table| {
            table
                .foreign_uuid("project_id")
                .nullable()
                .references("projects")
                .null_on_delete();
            table.index(["project_id"]);
        })
        .await
}
