use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("files", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table
                .foreign_uuid("issue_id")
                .nullable()
                .references("issues")
                .null_on_delete();
            table
                .foreign_uuid("comment_id")
                .nullable()
                .references("comments")
                .null_on_delete();
            table.foreign_uuid("uploader_id").references("users");
            table.text("disk");
            table.text("path");
            table.text("name");
            table.text("mime");
            table.big_integer("size");
            table.timestamp("deleted_at").nullable();
            table.timestamp("created_at");
            table.unique(["disk", "path"]);
            table.check("files_disk_check", db::raw!("char_length(disk) between 1 and 32"));
            table.check("files_path_check", db::raw!("char_length(path) between 1 and 1024"));
            table.check("files_name_check", db::raw!("char_length(name) between 1 and 255"));
            table.check("files_mime_check", db::raw!("char_length(mime) between 1 and 255"));
            table.check("files_size_check", db::raw!("size >= 0"));
        })
        .await?;

    tx.query("CREATE INDEX files_deleted_at_index ON files (deleted_at) WHERE deleted_at IS NOT NULL")
        .statement()
        .await?;
    tx.query("CREATE INDEX files_issue_id_index ON files (issue_id) WHERE issue_id IS NOT NULL")
        .statement()
        .await?;
    tx.query("CREATE INDEX files_comment_id_index ON files (comment_id) WHERE comment_id IS NOT NULL")
        .statement()
        .await?;

    Ok(())
}
