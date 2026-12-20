use laravel::db::{self, Transaction};

const RELEASE_STATEMENTS: [&str; 11] = [
    "CREATE UNIQUE INDEX apps_project_name_unique ON apps (project_id, lower(name))",
    "CREATE UNIQUE INDEX releases_project_version_unique ON releases (project_id, lower(version)) \
     WHERE stage <> 'canceled' AND deleted_at IS NULL",
    "CREATE INDEX app_versions_live_index ON app_versions (app_id, released_on DESC, created_at DESC)",
    "ALTER TABLE issues ADD COLUMN release_id uuid NULL",
    "ALTER TABLE issues ADD FOREIGN KEY (project_id, release_id) REFERENCES releases (project_id, id) \
     ON DELETE SET NULL (release_id)",
    "CREATE INDEX issues_release_id_index ON issues (release_id) WHERE release_id IS NOT NULL",
    "ALTER TABLE activity ADD COLUMN release_id uuid NULL REFERENCES releases (id) ON DELETE CASCADE",
    "ALTER TABLE activity DROP CONSTRAINT activity_subject_check",
    "ALTER TABLE activity ADD CONSTRAINT activity_subject_check CHECK (num_nonnulls(issue_id, epic_id, release_id) = 1) NOT VALID",
    "ALTER TABLE activity VALIDATE CONSTRAINT activity_subject_check",
    "CREATE INDEX activity_release_feed_index ON activity (release_id, created_at, id) WHERE release_id IS NOT NULL",
];

async fn create_releases(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("releases", |table| {
            table.uuid("id").primary();
            table.uuid("workspace_id");
            table.uuid("project_id");
            table.text("version");
            table.text("name").nullable();
            table.text("stage");
            table.date("target_date").nullable();
            table.date("released_on").nullable();
            table.text("notes").default("");
            table.text("release_notes").default("");
            table.timestamp("created_at");
            table.timestamp("updated_at");
            table.timestamp("deleted_at").nullable();
            table
                .foreign(["workspace_id", "project_id"])
                .references("projects", ["workspace_id", "id"])
                .cascade_on_delete();
            table.unique(["project_id", "id"]);
            table.index(["deleted_at"]);
            table.check(
                "releases_version_check",
                db::raw!("version = btrim(version) and char_length(version) between 1 and 64"),
            );
            table.check("releases_name_check", db::raw!("char_length(name) between 1 and 255"));
            table.check(
                "releases_stage_check",
                db::raw!("stage in ('planned', 'in_progress', 'released', 'canceled')"),
            );
            table.check("releases_notes_check", db::raw!("char_length(notes) <= 100000"));
            table.check(
                "releases_release_notes_check",
                db::raw!("char_length(release_notes) <= 100000"),
            );
            table.check(
                "releases_released_not_trashed_check",
                db::raw!("released_on is null or deleted_at is null"),
            );
        })
        .await
}

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("apps", |table| {
            table.uuid("id").primary();
            table.uuid("workspace_id");
            table.uuid("project_id");
            table.text("name");
            table.timestamp("created_at");
            table.timestamp("updated_at");
            table
                .foreign(["workspace_id", "project_id"])
                .references("projects", ["workspace_id", "id"])
                .cascade_on_delete();
            table.unique(["project_id", "id"]);
            table.check("apps_name_check", db::raw!("char_length(name) between 1 and 64"));
        })
        .await?;

    create_releases(tx).await?;

    tx.schema()
        .create("release_apps", |table| {
            table.uuid("project_id");
            table.uuid("release_id");
            table.uuid("app_id");
            table.text("version");
            table.primary(["release_id", "app_id"]);
            table
                .foreign(["project_id", "release_id"])
                .references("releases", ["project_id", "id"])
                .cascade_on_delete();
            table
                .foreign(["project_id", "app_id"])
                .references("apps", ["project_id", "id"])
                .cascade_on_delete();
            table.check(
                "release_apps_version_check",
                db::raw!("version = btrim(version) and char_length(version) between 1 and 64"),
            );
        })
        .await?;

    tx.schema()
        .create("app_versions", |table| {
            table.uuid("id").primary();
            table.uuid("project_id");
            table.uuid("app_id");
            table.text("version");
            table.date("released_on");
            table.uuid("release_id").nullable();
            table.foreign_uuid("actor_id").references("users");
            table.foreign_uuid("on_behalf_of").nullable().references("users");
            table.timestamp("created_at");
            table
                .foreign(["project_id", "app_id"])
                .references("apps", ["project_id", "id"])
                .cascade_on_delete();
            table
                .foreign(["project_id", "release_id"])
                .references("releases", ["project_id", "id"]);
            table.check(
                "app_versions_version_check",
                db::raw!("version = btrim(version) and char_length(version) between 1 and 64"),
            );
        })
        .await?;

    tx.schema()
        .create("issue_apps", |table| {
            table.foreign_uuid("issue_id").references("issues").cascade_on_delete();
            table.foreign_uuid("app_id").references("apps").cascade_on_delete();
            table.primary(["issue_id", "app_id"]);
            table.index(["app_id"]);
        })
        .await?;

    tx.schema()
        .alter("projects", |table| {
            table.text("version_scheme").default("none");
            table.text("calver_format").default("YYYYMMDD.PATCH");
            table.check(
                "projects_version_scheme_check",
                db::raw!("version_scheme in ('none', 'semver', 'calver')"),
            );
        })
        .await?;

    for statement in RELEASE_STATEMENTS {
        tx.query(statement).statement().await?;
    }

    Ok(())
}
