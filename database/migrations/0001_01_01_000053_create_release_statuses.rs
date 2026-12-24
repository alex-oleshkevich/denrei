use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("release_statuses", |table| {
            table.uuid("id").primary();
            table
                .foreign_uuid("project_id")
                .references("projects")
                .cascade_on_delete();
            table.text("name");
            table.text("category");
            table.double("sort_order");
            table.timestamp("created_at");
            table.timestamp("updated_at");
            table.unique(["project_id", "id", "category"]);
            table.check(
                "release_statuses_name_check",
                db::raw!("char_length(name) between 1 and 32"),
            );
            table.check(
                "release_statuses_category_check",
                db::raw!("category in ('planning', 'stabilizing', 'released', 'canceled')"),
            );
        })
        .await?;

    tx.query(
        "CREATE UNIQUE INDEX release_statuses_project_name_unique ON release_statuses (project_id, lower(name));
         CREATE UNIQUE INDEX release_statuses_released_unique ON release_statuses (project_id)
             WHERE category = 'released';
         CREATE UNIQUE INDEX release_statuses_canceled_unique ON release_statuses (project_id)
             WHERE category = 'canceled';
         INSERT INTO release_statuses (id, project_id, name, category, sort_order, created_at, updated_at)
         SELECT gen_random_uuid(), projects.id, seed.name, seed.category, seed.sort_order, now(), now()
         FROM projects CROSS JOIN (VALUES
             ('Planned', 'planning', 1),
             ('Code freeze', 'stabilizing', 1),
             ('Staging', 'stabilizing', 2),
             ('Released', 'released', 1),
             ('Canceled', 'canceled', 1)
         ) AS seed (name, category, sort_order);",
    )
    .unprepared()
    .await?;

    tx.schema()
        .alter("releases", |table| {
            table.drop_check("releases_stage_check");
            table.uuid("status_id").nullable();
        })
        .await?;

    tx.query(
        "UPDATE releases SET stage = 'planning' WHERE stage IN ('planned', 'in_progress');
         UPDATE releases SET status_id = release_statuses.id FROM release_statuses
         WHERE release_statuses.project_id = releases.project_id AND release_statuses.category = releases.stage;",
    )
    .unprepared()
    .await?;

    tx.schema()
        .alter("releases", |table| {
            table.uuid("status_id").change();
            table.check(
                "releases_stage_check",
                db::raw!("stage in ('planning', 'stabilizing', 'released', 'canceled')"),
            );
            table
                .foreign(["project_id", "status_id", "stage"])
                .references("release_statuses", ["project_id", "id", "category"])
                .deferrable();
        })
        .await
}
