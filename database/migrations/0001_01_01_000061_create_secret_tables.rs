use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query(
        "CREATE TABLE secret_providers (
            id uuid PRIMARY KEY,
            workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
            name text NOT NULL,
            kind text NOT NULL CHECK (kind IN ('vault', '1password')),
            url text,
            credentials text NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            CHECK ((kind = 'vault') = (url IS NOT NULL)),
            UNIQUE (workspace_id, name)
        );
        CREATE TABLE project_secrets (
            id uuid PRIMARY KEY,
            workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
            project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
            name text NOT NULL,
            description text NOT NULL,
            scope text NOT NULL CHECK (scope IN ('project', 'exact', 'pattern', 'previews')),
            environment_id uuid REFERENCES environments ON DELETE CASCADE,
            pattern text,
            provider_id uuid REFERENCES secret_providers,
            source text NOT NULL,
            mode text NOT NULL CHECK (mode IN ('direct', 'proxy')),
            hosts text[] NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            CHECK ((scope = 'exact') = (environment_id IS NOT NULL)),
            CHECK ((scope = 'pattern') = (pattern IS NOT NULL)),
            CHECK ((mode = 'proxy') = (cardinality(hosts) > 0)),
            UNIQUE NULLS NOT DISTINCT (project_id, name, scope, environment_id, pattern)
        );
        CREATE INDEX project_secrets_provider ON project_secrets (provider_id);
        CREATE INDEX project_secrets_environment ON project_secrets (environment_id);
        CREATE TABLE secret_agents (
            secret_id uuid REFERENCES project_secrets ON DELETE CASCADE,
            agent_id uuid REFERENCES users ON DELETE CASCADE,
            PRIMARY KEY (secret_id, agent_id)
        );
        CREATE INDEX secret_agents_agent ON secret_agents (agent_id);
        CREATE TABLE secret_access (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            workspace_id uuid NOT NULL,
            project_id uuid NOT NULL,
            agent_id uuid NOT NULL,
            session_id uuid NOT NULL,
            secret_id uuid,
            operation text NOT NULL,
            result text NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX secret_access_project ON secret_access (project_id, created_at DESC);",
    )
    .unprepared()
    .await?;

    Ok(())
}
