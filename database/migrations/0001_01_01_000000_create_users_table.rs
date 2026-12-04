use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("users", |table| {
            table.uuid("id").primary();
            table.text("name");
            table.text("email").unique();
            table.timestamp("email_verified_at").nullable();
            table.text("password").nullable();
            table.remember_token();
            table.text("external_id").nullable().unique();
            table.timestamps();
            table.check("users_name_check", db::raw!("char_length(name) between 1 and 100"));
            table.check("users_email_check", db::raw!("email = lower(email)"));
        })
        .await?;

    tx.schema()
        .create("sessions", |table| {
            table.string("id").primary();
            table.uuid("user_id").nullable().index();
            table.string("ip_address").length(45).nullable();
            table.text("user_agent").nullable();
            table.long_text("payload");
            table.timestamp("last_activity").index();
        })
        .await
}
