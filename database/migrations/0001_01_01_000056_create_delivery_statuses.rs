use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("delivery_statuses", |table| {
            table.uuid("id").primary();
            table.uuid("project_id");
            table.uuid("app_id");
            table.text("name");
            table.text("category");
            table.double("sort_order");
            table.timestamp("created_at");
            table.timestamp("updated_at");
            table
                .foreign(["project_id", "app_id"])
                .references("apps", ["project_id", "id"])
                .cascade_on_delete();
            table.unique(["app_id", "id"]);
            table.check(
                "delivery_statuses_name_check",
                db::raw!("char_length(name) between 1 and 32"),
            );
            table.check(
                "delivery_statuses_category_check",
                db::raw!("category in ('pending', 'active', 'live', 'failed')"),
            );
        })
        .await?;

    tx.query(
        "CREATE UNIQUE INDEX delivery_statuses_app_name_unique ON delivery_statuses (app_id, lower(name));
         INSERT INTO delivery_statuses (id, project_id, app_id, name, category, sort_order, created_at, updated_at)
         SELECT gen_random_uuid(), apps.project_id, apps.id, seed.name, seed.category, seed.sort_order, now(), now()
         FROM apps CROSS JOIN (VALUES
             ('Pending', 'pending', 1),
             ('Deploying', 'active', 1),
             ('Deployed', 'live', 1),
             ('Failed', 'failed', 1)
         ) AS seed (name, category, sort_order);",
    )
    .unprepared()
    .await?;

    tx.schema()
        .alter("release_apps", |table| {
            table.uuid("delivery_status_id").nullable();
            table.text("delivery_url").nullable();
            table.timestamp("delivered_at").nullable();
            table.check(
                "release_apps_delivery_url_check",
                db::raw!("char_length(delivery_url) <= 2000"),
            );
        })
        .await?;

    tx.query(
        "UPDATE release_apps SET delivery_status_id = status.id
         FROM delivery_statuses status
         WHERE status.app_id = release_apps.app_id AND status.category = CASE WHEN EXISTS (
             SELECT 1 FROM app_versions v
             WHERE v.release_id = release_apps.release_id AND v.app_id = release_apps.app_id
               AND v.version = release_apps.version
         ) THEN 'live' ELSE 'pending' END",
    )
    .unprepared()
    .await?;

    tx.schema()
        .alter("release_apps", |table| {
            table.uuid("delivery_status_id").change();
            table
                .foreign(["app_id", "delivery_status_id"])
                .references("delivery_statuses", ["app_id", "id"])
                .deferrable();
        })
        .await?;

    tx.schema()
        .alter("app_versions", |table| {
            table.drop_foreign("app_versions_project_id_release_id_foreign");
        })
        .await?;

    // The schema builder cannot limit SET NULL to one column of the key.
    tx.query(
        "ALTER TABLE app_versions ADD CONSTRAINT app_versions_project_id_release_id_foreign
         FOREIGN KEY (project_id, release_id) REFERENCES releases (project_id, id) ON DELETE SET NULL (release_id)",
    )
    .unprepared()
    .await?;

    Ok(())
}
