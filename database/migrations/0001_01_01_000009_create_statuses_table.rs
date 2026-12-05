use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("statuses", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("project_id").constrained().cascade_on_delete();
            table.text("name");
            table.text("category");
            table.double("sort_order");
            table.timestamp("created_at");
            table.timestamp("updated_at");
            table.unique(["project_id", "name"]);
            table.unique(["project_id", "id"]);
            table.check("statuses_name_check", db::raw!("char_length(name) between 1 and 32"));
            table.check(
                "statuses_category_check",
                db::raw!("category in ('backlog', 'unstarted', 'started', 'completed', 'canceled', 'duplicate')"),
            );
        })
        .await?;

    tx.query("CREATE UNIQUE INDEX statuses_project_duplicate_unique ON statuses (project_id) WHERE category = 'duplicate'")
        .statement()
        .await?;

    tx.query(
        "INSERT INTO statuses (id, project_id, name, category, sort_order, created_at, updated_at)
         SELECT gen_random_uuid(), projects.id, seed.name, seed.category, 1, now(), now()
         FROM projects
         CROSS JOIN (VALUES
             ('Backlog', 'backlog'),
             ('Todo', 'unstarted'),
             ('In Progress', 'started'),
             ('Done', 'completed'),
             ('Canceled', 'canceled'),
             ('Duplicate', 'duplicate')
         ) AS seed (name, category)",
    )
    .statement()
    .await?;

    Ok(())
}
