use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("page_documents", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.foreign_uuid("page_id").constrained().cascade_on_delete();
            table.binary("state");
            table.big_integer("revision").default(1);
            table.timestamps();
            table.unique(["page_id"]);
            table.check(
                "page_documents_state_check",
                db::raw!("octet_length(state) <= 4194304"),
            );
        })
        .await
}
