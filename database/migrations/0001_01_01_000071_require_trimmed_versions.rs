use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    for table_name in ["releases", "release_apps", "app_versions"] {
        tx.schema()
            .alter(table_name, |table| {
                // The same characters as `str::trim`, listed because `\s` depends on the database locale.
                table.check(
                    format!("{table_name}_version_trimmed_check"),
                    db::raw!(
                        "version = btrim(version, U&'\\0009\\000A\\000B\\000C\\000D\\0020\\0085\\00A0\\1680\
                         \\2000\\2001\\2002\\2003\\2004\\2005\\2006\\2007\\2008\\2009\\200A\
                         \\2028\\2029\\202F\\205F\\3000')"
                    ),
                );
            })
            .await?;
    }

    Ok(())
}
