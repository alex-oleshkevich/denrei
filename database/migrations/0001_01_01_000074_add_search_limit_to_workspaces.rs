use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("workspaces", |table| {
            table.big_integer("search_limit_micro_usd").nullable();
            table.check(
                "workspaces_search_limit_micro_usd_check",
                db::raw!("search_limit_micro_usd is null or search_limit_micro_usd > 0"),
            );
        })
        .await
}
