use laravel::db::{self, Transaction};
use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::time::civil::Date;

#[model]
pub struct App {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Uuid,
    pub name: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[derive(db::FromRow)]
pub struct AppVersion {
    pub id: Uuid,
    pub project_id: Uuid,
    pub app_id: Uuid,
    pub version: String,
    pub released_on: Date,
    pub release_id: Option<Uuid>,
    pub actor_id: Uuid,
    pub on_behalf_of: Option<Uuid>,
    pub created_at: Timestamp,
}

impl AppVersion {
    #[expect(clippy::too_many_arguments, reason = "one argument per column of the row")]
    pub async fn record(
        tx: &mut Transaction<'_>,
        project_id: Uuid,
        app_id: Uuid,
        version: &str,
        released_on: Date,
        release_id: Option<Uuid>,
        actor_id: Uuid,
        on_behalf_of: Option<Uuid>,
    ) -> laravel::Result<()> {
        db::query!(
            tx,
            "INSERT INTO app_versions (id, project_id, app_id, version, released_on, release_id, actor_id, on_behalf_of, created_at) \
             VALUES (gen_random_uuid(), {project_id}, {app_id}, {version}, {released_on}, {release_id}, {actor_id}, {on_behalf_of}, now())"
        )
        .statement()
        .await?;

        Ok(())
    }

    pub async fn history(app_id: Uuid) -> laravel::Result<Vec<Self>> {
        db::query!("SELECT * FROM app_versions WHERE app_id = {app_id} ORDER BY released_on DESC, created_at DESC")
            .select_as::<Self>()
            .await
    }
}

#[model]
pub struct IssueApp {
    #[key]
    pub issue_id: Uuid,
    pub app_id: Uuid,
}
