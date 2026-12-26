use laravel::db::{self, Transaction};

async fn create_plans(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("plans", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table
                .foreign_uuid("project_id")
                .nullable()
                .references("projects")
                .cascade_on_delete();
            table.text("title");
            table.foreign_uuid("created_by").references("users");
            table.timestamp("deleted_at").nullable();
            table.text("scratchpad").default("");
            table.timestamps();
            table.check("plans_title_check", db::raw!("char_length(title) between 1 and 256"));
            table.check("plans_scratchpad_check", db::raw!("char_length(scratchpad) <= 100000"));
        })
        .await?;

    tx.query("CREATE INDEX plans_live_index ON plans (workspace_id, updated_at) WHERE deleted_at IS NULL")
        .statement()
        .await?;

    Ok(())
}

async fn create_mockups(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("mockups", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table
                .foreign_uuid("project_id")
                .nullable()
                .references("projects")
                .cascade_on_delete();
            table
                .foreign_uuid("plan_id")
                .nullable()
                .references("plans")
                .null_on_delete();
            table.text("kind");
            table.integer("number").nullable();
            table.text("name");
            table.text("device").nullable();
            table.jsonb("parts").nullable();
            table.text("html").nullable();
            table.integer("revision").default(1);
            table.text("source_path").nullable();
            table
                .foreign_uuid("variant_of_id")
                .nullable()
                .references("mockups")
                .null_on_delete();
            table.foreign_uuid("created_by").references("users");
            table.timestamp("deleted_at").nullable();
            table.timestamps();
            table.unique(["workspace_id", "number"]);
            table.index(["plan_id"]);
            table.check("mockups_kind_check", db::raw!("kind in ('screen', 'component')"));
            table.check("mockups_number_check", db::raw!("number is null or kind = 'screen'"));
            table.check("mockups_name_check", db::raw!("char_length(name) between 1 and 255"));
            table.check(
                "mockups_device_check",
                db::raw!("device is null or (kind = 'screen' and device in ('phone', 'tablet', 'desktop'))"),
            );
            table.check("mockups_parts_check", db::raw!("octet_length(parts::text) <= 1048576"));
            table.check("mockups_html_check", db::raw!("octet_length(html) <= 512000"));
            table.check("mockups_content_check", db::raw!("num_nonnulls(parts, html) = 1"));
        })
        .await?;

    tx.query("CREATE UNIQUE INDEX mockups_component_name_unique ON mockups (project_id, name) WHERE kind = 'component'")
        .statement()
        .await?;

    tx.schema()
        .create("mockup_versions", |table| {
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.foreign_uuid("mockup_id").references("mockups").cascade_on_delete();
            table.integer("number");
            table.jsonb("content").nullable();
            table.text("html").nullable();
            table.text("prompt").nullable();
            table.timestamp("approved_at").nullable();
            table.foreign_uuid("approved_by").nullable().references("users");
            table.foreign_uuid("created_by").references("users");
            table.timestamp("created_at");
            table.primary(["mockup_id", "number"]);
        })
        .await?;

    tx.schema()
        .create("mockup_comments", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.foreign_uuid("mockup_id").references("mockups").cascade_on_delete();
            table.text("part_id").nullable();
            table.double("x");
            table.double("y");
            table.text("body");
            table.foreign_uuid("author_id").references("users");
            table.timestamp("resolved_at").nullable();
            table.timestamp("deleted_at").nullable();
            table.timestamps();
            table.index(["mockup_id"]);
            table.check("mockup_comments_place_check", db::raw!("x between 0 and 1 and y between 0 and 1"));
            table.check(
                "mockup_comments_body_check",
                db::raw!("char_length(body) between 1 and 10000"),
            );
        })
        .await?;

    tx.schema()
        .create("issue_mockups", |table| {
            table.foreign_uuid("issue_id").references("issues").cascade_on_delete();
            table.foreign_uuid("mockup_id").references("mockups").cascade_on_delete();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.timestamp("created_at");
            table.primary(["issue_id", "mockup_id"]);
            table.index(["mockup_id"]);
        })
        .await
}

async fn create_plan_items(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("plan_items", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.foreign_uuid("plan_id").references("plans").cascade_on_delete();
            table.text("kind");
            table.jsonb("body");
            table.double("sort_order").nullable();
            table
                .foreign_uuid("epic_item_id")
                .nullable()
                .references("plan_items")
                .null_on_delete();
            table
                .foreign_uuid("epic_id")
                .nullable()
                .references("epics")
                .cascade_on_delete();
            table
                .foreign_uuid("issue_id")
                .nullable()
                .references("issues")
                .cascade_on_delete();
            table.double("x").nullable();
            table.double("y").nullable();
            table.double("w").nullable();
            table.double("h").nullable();
            table.double("z").nullable();
            table
                .foreign_uuid("page_id")
                .nullable()
                .references("plan_items")
                .null_on_delete();
            table
                .foreign_uuid("frame_id")
                .nullable()
                .references("plan_items")
                .null_on_delete();
            table
                .foreign_uuid("from_id")
                .nullable()
                .references("plan_items")
                .cascade_on_delete();
            table
                .foreign_uuid("to_id")
                .nullable()
                .references("plan_items")
                .cascade_on_delete();
            table
                .foreign_uuid("mockup_id")
                .nullable()
                .references("mockups")
                .cascade_on_delete();
            table
                .foreign_uuid("file_id")
                .nullable()
                .references("files")
                .cascade_on_delete();
            table.timestamp("deleted_at").nullable();
            table.timestamps();
            table.unique(["plan_id", "epic_id"]);
            table.unique(["issue_id"]);
            table.unique(["mockup_id"]);
            table.index(["workspace_id"]);
            table.index(["plan_id"]);
            table.index(["epic_item_id"]);
            table.index(["epic_id"]);
            table.index(["page_id"]);
            table.index(["frame_id"]);
            table.index(["from_id"]);
            table.index(["to_id"]);
            table.index(["file_id"]);
            table.check(
                "plan_items_kind_check",
                db::raw!(
                    "kind in ('epic', 'draft', 'fact', 'page', 'sticky', 'shape', 'text', 'arrow', 'frame', 'screen', \
                     'ink', 'image', 'card', 'dot', 'rule', 'code')"
                ),
            );
            table.check("plan_items_body_check", db::raw!("octet_length(body::text) <= 262144"));
            table.check(
                "plan_items_arrow_check",
                db::raw!("kind = 'arrow' or num_nonnulls(from_id, to_id) = 0"),
            );
            table.check(
                "plan_items_screen_check",
                db::raw!("(kind = 'screen') = (mockup_id is not null)"),
            );
        })
        .await
}

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    create_plans(tx).await?;
    create_mockups(tx).await?;
    create_plan_items(tx).await?;

    tx.schema()
        .create("plan_changes", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.foreign_uuid("plan_id").references("plans").cascade_on_delete();
            table.uuid("prompt_entry_id").nullable();
            table.jsonb("changes");
            table.timestamp("undone_at").nullable();
            table.timestamp("created_at");
            table.unique(["prompt_entry_id"]);
            table.index(["plan_id", "created_at"]);
        })
        .await?;

    tx.schema()
        .alter("agent_sessions", |table| {
            table.foreign_uuid("plan_id").nullable().references("plans").null_on_delete();
        })
        .await?;
    tx.schema()
        .alter("workspaces", |table| {
            table.integer("next_mockup_number").default(1);
        })
        .await?;
    tx.schema()
        .alter("reference_targets", |table| {
            table.foreign_uuid("plan_id").nullable().references("plans").cascade_on_delete();
            table.drop_check("reference_targets_target_check");
        })
        .await?;
    tx.schema()
        .alter("reference_targets", |table| {
            table.check(
                "reference_targets_target_check",
                db::raw!("num_nonnulls(issue_id, project_id, plan_id) = 1"),
            );
        })
        .await
}
