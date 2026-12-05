use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("projects", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.text("key");
            table.text("name");
            table.text("hue");
            table.timestamps();
            table.unique(["workspace_id", "key"]);
            table.check("projects_key_check", db::raw!("key ~ '^[A-Z][A-Z0-9]{{1,4}}$'"));
            table.check("projects_name_check", db::raw!("char_length(name) between 1 and 64"));
            table.check(
                "projects_hue_check",
                db::raw!("hue in ('red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink')"),
            );
        })
        .await?;

    Ok(())
}
