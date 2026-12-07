use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("users", |table| {
            table.text("kind").default("human");
            table.text("description").nullable();
            table
                .foreign_uuid("created_by")
                .nullable()
                .references("users")
                .null_on_delete();
            table.check("users_kind_check", db::raw!("kind in ('human', 'agent')"));
            table.check(
                "users_description_check",
                db::raw!("char_length(description) <= 280"),
            );
        })
        .await?;

    tx.schema()
        .alter("issues", |table| {
            table
                .foreign_uuid("delegate_id")
                .nullable()
                .references("users")
                .null_on_delete();
        })
        .await?;

    tx.query("CREATE INDEX issues_delegate_id_index ON issues (delegate_id) WHERE delegate_id IS NOT NULL")
        .statement()
        .await?;

    Ok(())
}
