use laravel::config::database::{ConnectionConfig, Source};
use laravel::db::sqlx::postgres::PgConnection;
use laravel::db::sqlx::{self, Connection};
use laravel::db::{self, AnyConnection};
use laravel::str::{Uuid, uuid};

pub async fn committing() -> (AnyConnection, String) {
    let database = db::query!("SELECT current_database()")
        .scalar::<String>()
        .await
        .expect("a database name")
        .expect("a database name");
    let Source::Url(url) = db::default_connection()
        .expect("a default connection")
        .configuration()
        .source
        .clone()
    else {
        panic!("the default connection is configured with a URL");
    };
    let (server, _) = url.rsplit_once('/').expect("a database in the URL");
    let url = format!("{server}/{database}");
    let connection = db::manager()
        .connect(ConnectionConfig::new(url.clone()))
        .expect("a connection");

    (connection, url)
}

pub struct CommittedRow {
    pub id: Uuid,
    table: &'static str,
    url: String,
}

impl CommittedRow {
    pub fn new(id: Uuid, table: &'static str, url: &str) -> Self {
        Self {
            id,
            table,
            url: url.to_owned(),
        }
    }
}

// Test database copies persist between runs, so a panicking test must still delete its committed rows.
impl Drop for CommittedRow {
    fn drop(&mut self) {
        let (id, url, table) = (self.id.to_string(), self.url.clone(), self.table);
        let cleanup = std::thread::spawn(move || {
            let Ok(runtime) = tokio::runtime::Builder::new_current_thread().enable_all().build() else {
                return;
            };
            runtime.block_on(async {
                if let Ok(mut connection) = PgConnection::connect(&url).await {
                    let _ = sqlx::query(sqlx::AssertSqlSafe(format!("DELETE FROM {table} WHERE id = $1::uuid")))
                        .bind(id)
                        .execute(&mut connection)
                        .await;
                }
            });
        });
        let _ = cleanup.join();
    }
}

pub fn slug_for(workspace_id: Uuid) -> String {
    format!("sync-{}", &workspace_id.simple().to_string()[..12])
}

pub async fn a_committed_workspace(connection: &AnyConnection, url: &str) -> CommittedRow {
    let workspace_id = uuid();
    let slug = slug_for(workspace_id);

    db::query!(
        connection,
        "INSERT INTO workspaces (id, name, slug, created_at, updated_at) VALUES ({workspace_id}, 'Sync', {slug}, now(), now())"
    )
    .statement()
    .await
    .expect("an inserted workspace");

    CommittedRow::new(workspace_id, "workspaces", url)
}
