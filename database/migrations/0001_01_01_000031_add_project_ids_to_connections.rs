use laravel::db::AnyTransaction;

const STATEMENTS: [&str; 2] = [
    "ALTER TABLE connections ADD COLUMN project_ids jsonb NULL \
     CONSTRAINT connections_project_ids_check CHECK (project_ids IS NULL OR \
     (jsonb_typeof(project_ids) = 'array' AND jsonb_array_length(project_ids) BETWEEN 1 AND 100))",
    "ALTER TABLE oauth_codes ADD COLUMN project_ids jsonb NULL \
     CONSTRAINT oauth_codes_project_ids_check CHECK (project_ids IS NULL OR \
     (jsonb_typeof(project_ids) = 'array' AND jsonb_array_length(project_ids) BETWEEN 1 AND 100))",
];

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    for statement in STATEMENTS {
        tx.query(statement).statement().await?;
    }

    Ok(())
}
