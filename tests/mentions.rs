#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::models::User;
use http::{a_project, a_workspace_with_member, issue_url, issues_url};
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join_disabled};
use serde_json::{Value, json};

async fn an_issue_saying(
    app: &Application,
    slug: &str,
    project: &Value,
    user: &User,
    title: &str,
    description: &str,
) -> Value {
    app.post(issues_url(slug, project))
        .json(json!({ "title": title, "type": "task", "description": description }))
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

async fn mentioned_in(app: &Application, project: &Value, issue: &Value, user: &User) -> Vec<Value> {
    let url = format!("{}/mentioned-in", issue_url("acme", project, issue));
    let list: Value = app.get(url).acting_as(user).await.assert_ok().json();
    list["issues"].as_array().expect("a list").clone()
}

fn titles(list: &[Value]) -> Vec<&str> {
    list.iter()
        .map(|item| item["title"].as_str().expect("a title"))
        .collect()
}

// GIVEN B's description holds A's id token and C's holds A's bare key PAY-1
// AND a trashed issue D also mentions A
// WHEN A's mentioned-in list is read
// THEN it holds B and C with their keys, and not A itself or the trashed D
#[laravel::test]
async fn an_issue_lists_the_live_issues_that_mention_it(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let web = a_project(&app, "acme", &member, "WEB").await;
    let a = an_issue_saying(&app, "acme", &pay, &member, "A", "see PAY-1 itself").await;
    let id = a["issue_id"].as_str().expect("an id");
    an_issue_saying(
        &app,
        "acme",
        &web,
        &member,
        "B",
        &format!("blocked by [[issue:{id}]] today"),
    )
    .await;
    an_issue_saying(&app, "acme", &pay, &member, "C", "follows up on PAY-1.").await;
    let trashed = an_issue_saying(&app, "acme", &web, &member, "D", "PAY-1 again").await;
    app.delete(issue_url("acme", &web, &trashed))
        .acting_as(&member)
        .await
        .assert_ok();

    let list = mentioned_in(&app, &pay, &a, &member).await;

    assert_eq!(titles(&list), ["C", "B"]);
    assert_eq!(list[0]["key"], "PAY-2");
    assert_eq!(list[1]["key"], "WEB-1");
}

// GIVEN issue A in workspace "acme" and an issue in workspace "globex" that says PAY-1
// WHEN A's list is read, and a stranger or a disabled member asks for it
// THEN the list is empty
// AND the stranger and the disabled member get 404
#[laravel::test]
async fn mentions_stay_inside_the_workspace(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let a = an_issue_saying(&app, "acme", &pay, &member, "A", "").await;
    let other_owner = a_user("other@example.com").await;
    a_workspace(&other_owner, "globex").await;
    let globex_pay = a_project(&app, "globex", &other_owner, "PAY").await;
    an_issue_saying(&app, "globex", &globex_pay, &other_owner, "Elsewhere", "PAY-1").await;

    assert!(mentioned_in(&app, &pay, &a, &member).await.is_empty());

    let url = format!("{}/mentioned-in", issue_url("acme", &pay, &a));
    let disabled = a_user("disabled@example.com").await;
    join_disabled(&workspace, &disabled).await;
    for user in [&other_owner, &disabled] {
        app.get(&url).acting_as(user).await.assert_not_found();
    }
}
