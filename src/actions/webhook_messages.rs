use std::collections::HashMap;

use laravel::db;
use laravel::str::Uuid;
use serde_json::{Map, Value, json};

use crate::actions::comments::comment_view;
use crate::actions::epic_comments::EpicCommentView;
use crate::actions::epics::epic_views;
use crate::actions::issues::issue_summary;
use crate::actions::oauth::app_url;
use crate::actions::pages::page_detail;
use crate::actions::releases::release_with_notes;
use crate::actions::webhooks::field_name;
use crate::models::{
    Activity, Comment, EpicComment, Issue, Page, Project, Release, User, Webhook, WebhookDelivery, Workspace,
};

#[derive(db::FromRow)]
struct Named {
    id: Uuid,
    name: String,
}

/// The JSON that a delivery sends. The caller stores it, so every retry sends the same bytes.
pub async fn message(webhook: &Webhook, delivery: &WebhookDelivery) -> laravel::Result<String> {
    let workspace = Workspace::find_or_fail(webhook.workspace_id).await?;
    let mut message = json!({
        "id": delivery.activity_id.unwrap_or(delivery.id),
        "event": delivery.event,
        "created_at": delivery.created_at,
        "workspace": { "id": workspace.id, "slug": workspace.slug },
    });
    if let Some(activity_id) = delivery.activity_id {
        let activity = Activity::find_or_fail(activity_id).await?;
        message["created_at"] = json!(activity.created_at);
        message["actor"] = actor(activity.actor_id).await?;
        message["change"] = change(workspace.id, &activity.data).await?;
        add_item(&mut message, &workspace, &activity).await?;
    }

    Ok(message.to_string())
}

/// The body of an event that has no activity row. The caller adds the id.
pub async fn direct_message(
    workspace_id: Uuid,
    project_id: Uuid,
    actor_id: Uuid,
    event: &str,
    fields: Value,
) -> laravel::Result<Value> {
    let workspace = Workspace::find_or_fail(workspace_id).await?;
    let mut message = fields;
    message["event"] = json!(event);
    message["created_at"] = json!(laravel::now().timestamp());
    message["workspace"] = json!({ "id": workspace.id, "slug": workspace.slug });
    message["actor"] = actor(actor_id).await?;
    add_project(&mut message, project_id).await?;

    Ok(message)
}

async fn actor(actor_id: Uuid) -> laravel::Result<Value> {
    let actor = User::find_or_fail(actor_id).await?;

    Ok(json!({ "id": actor.id, "name": actor.name, "kind": actor.kind }))
}

pub async fn issue_item(workspace_slug: &str, issue: &Issue) -> laravel::Result<Value> {
    let mut item = json!(issue_summary(issue).await?);
    item["issue_id"] = json!(issue.id);
    item["description"] = json!(issue.description);
    item["url"] = json!(format!(
        "{}/{workspace_slug}/issue/{}",
        app_url(),
        item["key"].as_str().unwrap_or_default()
    ));

    Ok(item)
}

async fn add_item(message: &mut Value, workspace: &Workspace, activity: &Activity) -> laravel::Result<()> {
    let base = format!("{}/{}", app_url(), workspace.slug);
    let is_comment = activity.kind.starts_with("comment.");
    let comment_id = activity.data["comment_id"]
        .as_str()
        .and_then(|id| id.parse::<Uuid>().ok());

    if let Some(issue_id) = activity.issue_id {
        let issue = Issue::find_or_fail(issue_id).await?;
        add_project(message, issue.project_id).await?;
        message["issue"] = issue_item(&workspace.slug, &issue).await?;
        if is_comment && let Some(comment_id) = comment_id {
            message["comment"] = json!(comment_view(Comment::find_or_fail(comment_id).await?).await?);
        }
    } else if let Some(epic_id) = activity.epic_id {
        let mut item = json!(epic_views(workspace.id, &[epic_id]).await?.pop());
        let key = add_project(message, id_in(&item, "project_id")?).await?;
        item["url"] = json!(format!("{base}/projects/{key}/epics/{epic_id}"));
        message["epic"] = item;
        if is_comment && let Some(comment_id) = comment_id {
            message["comment"] = json!(EpicCommentView::from(EpicComment::find_or_fail(comment_id).await?));
        }
    } else if let Some(release_id) = activity.release_id {
        let release = Release::find_or_fail(release_id).await?;
        let key = add_project(message, release.project_id).await?;
        let mut item = json!(release_with_notes(&release).await?);
        item["url"] = json!(format!("{base}/projects/{key}/releases/{release_id}"));
        message["release"] = item;
        if is_comment && let Some(comment_id) = comment_id {
            message["comment"] = json!(comment_view(Comment::find_or_fail(comment_id).await?).await?);
        }
    } else if let Some(page_id) = activity.page_id {
        let page = Page::find_or_fail(page_id).await?;
        if let Some(project_id) = page.project_id {
            add_project(message, project_id).await?;
        }
        let mut item = json!(page_detail(workspace.id, &page, None).await?);
        item["url"] = json!(format!("{base}/pages/{page_id}"));
        message["page"] = item;
    }

    Ok(())
}

fn id_in(item: &Value, key: &str) -> laravel::Result<Uuid> {
    item[key]
        .as_str()
        .and_then(|id| id.parse().ok())
        .ok_or_else(|| laravel::Error::msg("the item of a webhook message has no project"))
}

async fn add_project(message: &mut Value, project_id: Uuid) -> laravel::Result<String> {
    let project = Project::find_or_fail(project_id).await?;
    message["project"] = json!({ "id": project.id, "key": project.key, "name": project.name });

    Ok(project.key)
}

/// The activity data with a name beside each id: `{"field": "status_id", "to": "<id>"}` becomes
/// `{"field": "status", "to": {"id": "<id>", "name": "Done"}}`.
async fn change(workspace_id: Uuid, data: &Value) -> laravel::Result<Value> {
    let mut ids = Vec::new();
    collect_ids(data, &mut ids);
    let mut change = with_names(data, false, &names_of(workspace_id, ids).await?);
    if let Some(field) = data["field"].as_str() {
        change["field"] = json!(field_name(field));
    }

    Ok(change)
}

fn collect_ids(value: &Value, ids: &mut Vec<Uuid>) {
    match value {
        Value::String(text) => ids.extend(text.parse::<Uuid>()),
        Value::Array(items) => items.iter().for_each(|item| collect_ids(item, ids)),
        Value::Object(fields) => fields.values().for_each(|item| collect_ids(item, ids)),
        _ => {}
    }
}

/// Only an id gets a name. A title or a criterion that holds the text of an id stays as a person wrote it.
fn with_names(value: &Value, is_id: bool, names: &HashMap<String, String>) -> Value {
    match value {
        Value::String(id) if is_id => match names.get(id) {
            Some(name) => json!({ "id": id, "name": name }),
            None => json!({ "id": id }),
        },
        Value::Array(items) => items.iter().map(|item| with_names(item, is_id, names)).collect(),
        Value::Object(fields) => {
            // Issues that join or leave a release come from or go to another release, by its id.
            let changes_id = fields.contains_key("issue_ids")
                || fields.get("field").and_then(Value::as_str).is_some_and(is_id_field);
            fields
                .iter()
                .map(|(key, item)| {
                    let is_id = is_id_field(key) || (changes_id && matches!(key.as_str(), "from" | "to"));
                    (field_name(key), with_names(item, is_id, names))
                })
                .collect::<Map<_, _>>()
                .into()
        }
        _ => value.clone(),
    }
}

fn is_id_field(field: &str) -> bool {
    field.ends_with("_id") || field.ends_with("_ids")
}

async fn names_of(workspace_id: Uuid, ids: Vec<Uuid>) -> laravel::Result<HashMap<String, String>> {
    if ids.is_empty() {
        return Ok(HashMap::new());
    }

    let ids = db::Json(ids);
    let named = db::query!(
        "WITH wanted AS (SELECT value::uuid AS id FROM jsonb_array_elements_text({ids}::jsonb)), \
              ours AS (SELECT id, name FROM projects WHERE workspace_id = {workspace_id}) \
         SELECT id, name FROM ours JOIN wanted USING (id) \
         UNION ALL SELECT statuses.id, statuses.name FROM statuses JOIN wanted USING (id) JOIN ours ON ours.id = project_id \
         UNION ALL SELECT users.id, users.name FROM users JOIN wanted USING (id) \
             JOIN workspace_members ON user_id = users.id AND workspace_members.workspace_id = {workspace_id} \
         UNION ALL SELECT id, name FROM labels JOIN wanted USING (id) WHERE workspace_id = {workspace_id} \
         UNION ALL SELECT id, name FROM apps JOIN wanted USING (id) WHERE workspace_id = {workspace_id} \
         UNION ALL SELECT id, title FROM epics JOIN wanted USING (id) WHERE workspace_id = {workspace_id} \
         UNION ALL SELECT id, title FROM pages JOIN wanted USING (id) WHERE workspace_id = {workspace_id} \
         UNION ALL SELECT id, title FROM issues JOIN wanted USING (id) WHERE workspace_id = {workspace_id} \
         UNION ALL SELECT id, version FROM releases JOIN wanted USING (id) WHERE workspace_id = {workspace_id}"
    )
    .select_as::<Named>()
    .await?;

    Ok(named.into_iter().map(|row| (row.id.to_string(), row.name)).collect())
}
