use laravel::db::{self, FromRow};
use laravel::str::Uuid;
use serde_json::{Value, json};

use crate::http::github::{self, GithubRateLimit};
use crate::http::principal::is_active_member;
use crate::models::{AgentSession, SessionEntry};

const MAX_PATH_BYTES: usize = 1024;
const MAX_REF_BYTES: usize = 255;
// With quotes around each word, this stays within GitHub's limit of 256 characters.
const MAX_QUERY_BYTES: usize = 128;
const MAX_FILE_BYTES: usize = 64 * 1024;
const MAX_DIFF_BYTES: usize = 64 * 1024;
const MAX_BODY_CHARS: usize = 8 * 1024;
const MAX_ENTRIES: usize = 500;
const MAX_LISTED_REPOSITORIES: i64 = 100;

const OBJECT_QUERY: &str = "query($owner:String!, $name:String!, $expression:String!) {
    repository(owner:$owner, name:$name) {
        databaseId
        object(expression:$expression) {
            ... on Tree { entries { name type } }
            ... on Blob { text isTruncated }
        }
    }
}";
const COMMITS_QUERY: &str = "query($owner:String!, $name:String!, $expression:String!, $path:String) {
    repository(owner:$owner, name:$name) {
        databaseId
        object(expression:$expression) {
            ... on Commit {
                history(first:30, path:$path) { nodes { oid messageHeadline committedDate author { name } } }
            }
        }
    }
}";
const PULL_REQUESTS_QUERY: &str = "query($owner:String!, $name:String!, $states:[PullRequestState!]) {
    repository(owner:$owner, name:$name) {
        databaseId
        pullRequests(first:30, states:$states, orderBy:{field:UPDATED_AT, direction:DESC}) {
            nodes { number title state isDraft updatedAt headRefName baseRefName author { login } }
        }
    }
}";
const PULL_REQUEST_QUERY: &str = "query($owner:String!, $name:String!, $number:Int!) {
    repository(owner:$owner, name:$name) {
        databaseId
        pullRequest(number:$number) {
            number title state isDraft body headRefName baseRefName createdAt mergedAt author { login }
            files(first:100) { totalCount nodes { path changeType additions deletions } }
        }
    }
}";

#[derive(FromRow)]
struct LinkedRepository {
    repository_id: Uuid,
    path: String,
    project: String,
    host_repository_id: i64,
    installation_id: String,
}

impl LinkedRepository {
    fn installation_id(&self) -> laravel::Result<u64> {
        self.installation_id.parse().map_err(|_| unavailable())
    }

    async fn query(&self, query: &str, variables: Value) -> laravel::Result<Value> {
        github::repository_query(
            self.installation_id()?,
            self.host_repository_id,
            &self.path,
            query,
            variables,
        )
        .await
    }
}

pub fn tools() -> Vec<Value> {
    let path = json!({"type":"string","maxLength":MAX_PATH_BYTES});
    let git_ref = json!({"type":"string","maxLength":MAX_REF_BYTES,
        "description":"A branch, tag or commit SHA. Omit it for the default branch."});
    let file = parameters(&["path"], json!({"path":path,"ref":git_ref}));
    [
        ("repository_list", "List the connected repositories you can read.", json!({"type":"object","properties":{}})),
        (
            "repository_search",
            "Search the code of the default branch for words. GitHub allows only a few searches a minute.",
            parameters(&["query"], json!({"query":{"type":"string","maxLength":MAX_QUERY_BYTES}})),
        ),
        ("repository_tree", "List a directory. Use an empty path for the root.", file.clone()),
        ("repository_read", "Read a text file by its path relative to the repository root.", file),
        (
            "repository_commits",
            "List the latest commits. Give a path to list only those of one file or directory.",
            parameters(&[], json!({"path":path,"ref":git_ref})),
        ),
        (
            "repository_pull_requests",
            "List the pull requests updated last. The state is open when you omit it.",
            parameters(&[], json!({"state":{"type":"string","enum":["open","closed","all"]}})),
        ),
        (
            "repository_pull_request",
            "Read a pull request with its changed files and its diff.",
            parameters(&["number"], json!({"number":{"type":"integer","minimum":1}})),
        ),
    ]
    .into_iter()
    .map(|(name, description, parameters)| {
        json!({"type":"function","function":{"name":name,"description":description,"parameters":parameters}})
    })
    .collect()
}

/// The schema of a tool that works on one repository.
fn parameters(required: &[&str], mut properties: Value) -> Value {
    properties["repository_id"] = json!({"type":"string"});
    let required: Vec<&str> = ["repository_id"].iter().chain(required).copied().collect();
    json!({"type":"object","required":required,"additionalProperties":false,"properties":properties})
}

fn unavailable() -> laravel::Error {
    laravel::abort_with(422, "The repository or path is unavailable or too large.")
}

/// The caller checks the permission to send code to the provider.
pub async fn call(
    session: &AgentSession,
    prompt_entry_id: Uuid,
    name: &str,
    arguments: Value,
) -> laravel::Result<Value> {
    let repositories = readable_repositories(session, prompt_entry_id).await?;
    if name == "repository_list" {
        return Ok(repositories
            .into_iter()
            .map(|repository| {
                json!({"repository_id":repository.repository_id,"path":repository.path,"project":repository.project})
            })
            .collect());
    }
    let repository_id: Uuid = arguments["repository_id"]
        .as_str()
        .ok_or_else(unavailable)?
        .parse()
        .map_err(|_| unavailable())?;
    let repository = repositories
        .into_iter()
        .find(|repository| repository.repository_id == repository_id)
        .ok_or_else(unavailable)?;

    match read(&repository, name, &arguments).await {
        Err(error) => match error.downcast_ref::<GithubRateLimit>() {
            Some(GithubRateLimit(seconds)) => Ok(json!(format!(
                "GitHub is rate limiting requests. Try again in {seconds} seconds."
            ))),
            None => Err(error),
        },
        result => result,
    }
}

/// A project's chat reads that project's repositories. A chat without a project reads those of
/// every project that the author of the message can open.
async fn readable_repositories(
    session: &AgentSession,
    prompt_entry_id: Uuid,
) -> laravel::Result<Vec<LinkedRepository>> {
    let workspace_id = session.workspace_id;
    let project_id = session.project_id;
    if project_id.is_none() {
        let author_id = SessionEntry::first_where(
            SessionEntry::workspace_id.eq(workspace_id)
                & SessionEntry::session_id.eq(session.id)
                & SessionEntry::id.eq(prompt_entry_id),
        )
        .await?
        .and_then(|prompt| prompt.author_id)
        .ok_or_else(|| laravel::abort(403))?;
        // A key limited to some projects cannot write in a chat, so a member can open every project.
        if !is_active_member(workspace_id, author_id).await? {
            return Err(laravel::abort(403));
        }
    }

    db::query!(
        "SELECT r.id AS repository_id, r.path, p.key AS project, r.host_repository_id, c.installation_id
         FROM repositories r
         JOIN projects p ON p.id = r.project_id AND p.workspace_id = r.workspace_id
         JOIN code_hosts c ON c.id = r.code_host_id AND c.workspace_id = r.workspace_id
         WHERE r.workspace_id = {workspace_id} AND ({project_id}::uuid IS NULL OR r.project_id = {project_id})
         AND c.state = 'active' AND c.kind = 'github' ORDER BY r.path LIMIT {MAX_LISTED_REPOSITORIES}"
    )
    .select_as::<LinkedRepository>()
    .await
}

async fn read(repository: &LinkedRepository, name: &str, arguments: &Value) -> laravel::Result<Value> {
    match name {
        "repository_search" => {
            let words = arguments["query"]
                .as_str()
                .filter(|words| !words.trim().is_empty() && words.len() <= MAX_QUERY_BYTES)
                .ok_or_else(unavailable)?;
            let matches = github::search_code(
                repository.installation_id()?,
                repository.host_repository_id,
                &repository.path,
                words,
            )
            .await?;
            Ok(serde_json::to_value(matches)?)
        }
        "repository_tree" | "repository_read" => {
            let path = checked_path(arguments["path"].as_str().ok_or_else(unavailable)?)?;
            let expression = format!("{}:{path}", checked_ref(arguments)?);
            let mut object = repository.query(OBJECT_QUERY, json!({"expression":expression})).await?["object"].take();
            if name == "repository_tree" {
                let is_small = object["entries"]
                    .as_array()
                    .is_some_and(|entries| entries.len() <= MAX_ENTRIES);
                return is_small.then(|| object["entries"].take()).ok_or_else(unavailable);
            }
            let is_small = object["isTruncated"] == false
                && object["text"].as_str().is_some_and(|text| text.len() <= MAX_FILE_BYTES);
            is_small.then(|| object["text"].take()).ok_or_else(unavailable)
        }
        "repository_commits" => {
            let path = checked_path(arguments["path"].as_str().unwrap_or_default())?;
            let variables = json!({"expression":checked_ref(arguments)?,"path":(!path.is_empty()).then_some(path)});
            let mut found = repository.query(COMMITS_QUERY, variables).await?;
            let commits = found["object"]["history"]["nodes"].take();
            (!commits.is_null()).then_some(commits).ok_or_else(unavailable)
        }
        "repository_pull_requests" => {
            let states = match arguments["state"].as_str().unwrap_or("open") {
                "open" => json!(["OPEN"]),
                "closed" => json!(["CLOSED", "MERGED"]),
                "all" => Value::Null,
                _ => return Err(unavailable()),
            };
            let mut found = repository.query(PULL_REQUESTS_QUERY, json!({"states":states})).await?;
            Ok(found["pullRequests"]["nodes"].take())
        }
        "repository_pull_request" => {
            let number = arguments["number"]
                .as_i64()
                .and_then(|number| i32::try_from(number).ok())
                .filter(|number| *number > 0)
                .ok_or_else(unavailable)?;
            // This read proves that the path still names the linked repository, so it goes before the diff.
            let mut pull = repository.query(PULL_REQUEST_QUERY, json!({"number":number})).await?["pullRequest"].take();
            let body: String = pull["body"]
                .as_str()
                .ok_or_else(unavailable)?
                .chars()
                .take(MAX_BODY_CHARS)
                .collect();
            pull["body"] = json!(body);
            let diff =
                github::pull_request_diff(repository.installation_id()?, &repository.path, number, MAX_DIFF_BYTES)
                    .await?;
            let (diff, is_truncated) = diff.unzip();
            pull["diff"] = json!(diff);
            pull["diff_truncated"] = json!(is_truncated);
            Ok(pull)
        }
        _ => Err(unavailable()),
    }
}

fn checked_path(path: &str) -> laravel::Result<&str> {
    if path.len() > MAX_PATH_BYTES
        || path.chars().any(char::is_control)
        || (!path.is_empty() && path.split('/').any(|part| matches!(part, "" | "." | "..")))
    {
        return Err(unavailable());
    }

    Ok(path)
}

/// `HEAD` when the model names none. Git forbids these in a name, and they would make it another expression.
fn checked_ref(arguments: &Value) -> laravel::Result<&str> {
    let git_ref = arguments["ref"]
        .as_str()
        .filter(|git_ref| !git_ref.is_empty())
        .unwrap_or("HEAD");
    if git_ref.len() > MAX_REF_BYTES
        || git_ref.starts_with('-')
        || git_ref.contains("..")
        || git_ref.contains("@{")
        || git_ref
            .chars()
            .any(|character| character.is_control() || " ~^:?*[\\".contains(character))
    {
        return Err(unavailable());
    }

    Ok(git_ref)
}
