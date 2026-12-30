use denrei_protocol::MAX_REPOSITORIES;
use laravel::db;
use laravel::str::Uuid;
use serde_json::{Value, json};

use crate::http::github::repository_object;

const MAX_PATH_BYTES: usize = 1024;
const MAX_FILE_BYTES: usize = 64 * 1024;
const MAX_ENTRIES: usize = 500;

pub fn tools() -> Vec<Value> {
    let path = json!({
        "type":"object", "required":["repository_id","path"], "additionalProperties":false,
        "properties":{"repository_id":{"type":"string"},"path":{"type":"string","maxLength":MAX_PATH_BYTES}}
    });
    [
        ("repository_list", "List this project's connected repositories.", json!({"type":"object","properties":{}})),
        ("repository_tree", "List a directory on the default branch. Use an empty path for the root.", path.clone()),
        ("repository_read", "Read a text file on the default branch by its path relative to the repository root.", path),
    ].into_iter().map(|(name, description, parameters)| {
        json!({"type":"function","function":{"name":name,"description":description,"parameters":parameters}})
    }).collect()
}

fn unavailable() -> laravel::Error {
    laravel::abort_with(422, "The repository or path is unavailable or too large.")
}

pub async fn call(workspace_id: Uuid, project_id: Uuid, name: &str, arguments: Value) -> laravel::Result<Value> {
    let limit = MAX_REPOSITORIES as i64;
    let repositories = db::query!(
        "SELECT r.id, r.path, r.host_repository_id, c.installation_id FROM repositories r
         JOIN code_hosts c ON c.id = r.code_host_id AND c.workspace_id = r.workspace_id
         WHERE r.workspace_id = {workspace_id} AND r.project_id = {project_id}
         AND c.state = 'active' AND c.kind = 'github' ORDER BY r.path LIMIT {limit}"
    )
    .select_as::<(Uuid, String, i64, String)>()
    .await?;
    if name == "repository_list" {
        return Ok(repositories
            .into_iter()
            .map(|(id, path, _, _)| json!({"repository_id":id,"path":path}))
            .collect());
    }
    let id: Uuid = arguments["repository_id"]
        .as_str()
        .ok_or_else(unavailable)?
        .parse()
        .map_err(|_| unavailable())?;
    let (_, repository, host_id, installation) = repositories
        .into_iter()
        .find(|row| row.0 == id)
        .ok_or_else(unavailable)?;
    let path = arguments["path"].as_str().ok_or_else(unavailable)?;
    if !matches!(name, "repository_tree" | "repository_read")
        || path.len() > MAX_PATH_BYTES
        || path.chars().any(char::is_control)
        || (!path.is_empty() && path.split('/').any(|part| matches!(part, "" | "." | "..")))
    {
        return Err(unavailable());
    }
    let installation_id = installation.parse().map_err(|_| unavailable())?;
    let mut object = repository_object(installation_id, host_id, &repository, path).await?;
    match name {
        "repository_tree"
            if object["entries"]
                .as_array()
                .is_some_and(|entries| entries.len() <= MAX_ENTRIES) =>
        {
            Ok(object["entries"].take())
        }
        "repository_read"
            if object["isTruncated"] == false
                && object["text"].as_str().is_some_and(|text| text.len() <= MAX_FILE_BYTES) =>
        {
            Ok(object["text"].take())
        }
        _ => Err(unavailable()),
    }
}
