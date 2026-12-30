use crate::common::{CommittedRow, committing, http, mcp, roster, slug_for};

use app::models::User;
use http::{a_project, an_api_key, an_issue, issue_url};
use laravel::db;
use laravel::str::Uuid;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace};
use serde_json::Value;
use std::time::Duration;

const LOCK_TIMEOUT: Duration = Duration::from_secs(10);
const REPORTS_PER_MINUTE: usize = 60;
const URL_LENGTH: usize = 2000;

struct Acme {
    owner: User,
    project: Value,
    path: String,
    token: String,
    web: String,
}

fn text(value: &Value, field: &str) -> String {
    value[field].as_str().expect("a string field").to_owned()
}

async fn acme(app: &Application) -> Acme {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(app, "acme", &owner, "WEB").await;
    let path = format!("/api/workspaces/acme/projects/{}", text(&project, "project_id"));
    let token = an_api_key(app, &owner, "write").await;
    let web = an_app(app, &owner, &path, "web").await;

    Acme {
        owner,
        project,
        path,
        token,
        web,
    }
}

async fn an_app(app: &Application, owner: &User, project: &str, name: &str) -> String {
    let row = app
        .post(format!("{project}/apps"))
        .json(json!({ "name": name }))
        .acting_as(owner)
        .await
        .assert_created()
        .json();
    text(&row, "app_id")
}

async fn a_release(app: &Application, acme: &Acme, version: &str, app_ids: &[&str], target: Option<&str>) -> String {
    let apps: Vec<Value> = app_ids
        .iter()
        .map(|app_id| json!({ "app_id": app_id, "version": "3.2" }))
        .collect();
    let detail = app
        .post(format!("{}/releases", acme.path))
        .json(json!({ "version": version, "apps": apps, "target_date": target }))
        .acting_as(&acme.owner)
        .await
        .assert_created()
        .json();
    format!("{}/releases/{}", acme.path, text(&detail["release"], "release_id"))
}

fn release_id(release: &str) -> &str {
    release.rsplit('/').next().expect("a release id")
}

async fn set_status(app: &Application, acme: &Acme, release: &str, name: &str) {
    let statuses = app
        .get(format!("{}/release-statuses", acme.path))
        .acting_as(&acme.owner)
        .await
        .assert_ok()
        .json();
    let status = statuses
        .as_array()
        .expect("release statuses")
        .iter()
        .find(|status| status["name"] == name)
        .expect("a release status");
    app.patch(release)
        .json(json!({ "status_id": status["status_id"] }))
        .acting_as(&acme.owner)
        .await
        .assert_ok();
}

async fn report(app: &Application, acme: &Acme, body: Value) -> TestResponse {
    app.post(format!("{}/deliveries", acme.path))
        .token(&acme.token)
        .json(body)
        .await
}

async fn reported(app: &Application, acme: &Acme, name: &str, status: &str) -> Value {
    report(app, acme, json!({ "app": name, "version": "3.2", "status": status }))
        .await
        .assert_ok()
        .json()
}

async fn read(app: &Application, acme: &Acme, url: &str) -> Value {
    app.get(url).acting_as(&acme.owner).await.assert_ok().json()
}

async fn versions(app: &Application, acme: &Acme, app_id: &str) -> Vec<Value> {
    let rows = read(app, acme, &format!("{}/apps/{app_id}/versions", acme.path)).await;
    rows.as_array().expect("versions").clone()
}

async fn activity_count(kind: &str) -> i64 {
    db::query!("SELECT count(*) FROM activity WHERE kind = {kind}")
        .scalar::<i64>()
        .await
        .expect("a query")
        .expect("a count")
}

// A report picks the one open release that holds the app version, else the last released one.
// GIVEN web 3.2 in releases 3.2 and 3.3
// WHEN CI reports it without and then with a release, and again after one and after both are released
// THEN the reply is first 409 naming both, then 3.3, then the open 3.2, then 3.2 as the last released
#[laravel::test]
async fn a_report_finds_the_release_that_holds_the_app_version(app: Application) {
    let acme = acme(&app).await;
    let first = a_release(&app, &acme, "3.2", &[&acme.web], None).await;
    a_release(&app, &acme, "3.3", &[&acme.web], None).await;
    let deploying = json!({ "app": "WEB", "version": "3.2", "status": "active" });

    let ambiguous = report(&app, &acme, deploying.clone()).await.assert_status(409).json();
    assert_eq!(
        ambiguous["message"],
        "Several open releases have web 3.2: 3.3, 3.2. Send release to choose one."
    );
    let body = json!({ "app": "web", "version": "3.2", "status": "Deployed", "release": "3.3" });
    let chosen = report(&app, &acme, body).await.assert_ok().json();
    assert_eq!(chosen["release"]["version"], "3.3");
    assert_eq!(chosen["released"], true);
    assert_eq!(
        reported(&app, &acme, "web", "active").await["release"]["version"],
        "3.2"
    );

    app.post(format!("{first}/ship"))
        .json(json!({ "released_on": "2025-01-02" }))
        .acting_as(&acme.owner)
        .await
        .assert_ok();
    let late = reported(&app, &acme, "web", "failed").await;
    assert_eq!(late["release"]["version"], "3.3");
}

// A report that names nothing known is refused with the valid names.
// GIVEN web 3.2 only in a canceled release, and an app in another project
// WHEN CI reports an unknown app, an unknown status, and web 3.2
// THEN each reply is 422 and names only what this project has
#[laravel::test]
async fn a_report_that_matches_nothing_is_refused(app: Application) {
    let acme = acme(&app).await;
    let other = a_project(&app, "acme", &acme.owner, "OPS").await;
    let other = format!("/api/workspaces/acme/projects/{}", text(&other, "project_id"));
    an_app(&app, &acme.owner, &other, "secret").await;
    let release = a_release(&app, &acme, "3.2", &[&acme.web], None).await;
    set_status(&app, &acme, &release, "Canceled").await;

    for (name, version, status, field, message) in [
        ("secret", "3.2", "live", "app", "Unknown app 'secret'. Valid: web."),
        (
            "web",
            "3.2",
            "Released",
            "status",
            "Unknown status 'Released'. Valid: Pending, Deploying, Deployed, Failed.",
        ),
        (
            "web",
            "3.2",
            "live",
            "version",
            "No release has web 3.2. Release 3.2 has it, but it is canceled.",
        ),
        ("web", "9.9", "live", "version", "No release has web 9.9."),
    ] {
        let body = json!({ "app": name, "version": version, "status": status });
        let refused = report(&app, &acme, body).await.assert_unprocessable().json();
        assert_eq!(refused["errors"][field][0], message);
    }
}

// The last app to go live releases the release and hands unfinished issues to the next planned one.
// GIVEN release 3.2 in Code freeze with web and ios and an unfinished issue, and releases 3.3 and 3.4 planned
// WHEN web reports live today and ios reports live tomorrow
// THEN each live version has its own day, 3.2 is released on the second one
// AND the issue is now in 3.4, which has the earlier target date
#[laravel::test]
async fn the_last_live_report_releases_the_release(app: Application) {
    let acme = acme(&app).await;
    let ios = an_app(&app, &acme.owner, &acme.path, "ios").await;
    let release = a_release(&app, &acme, "3.2", &[&acme.web, &ios], None).await;
    a_release(&app, &acme, "3.3", &[], None).await;
    let next = a_release(&app, &acme, "3.4", &[], Some("2030-01-01")).await;
    let issue = an_issue(&app, "acme", &acme.project, &acme.owner, "Unfinished").await;
    let issue_url = issue_url("acme", &acme.project, &issue);
    app.patch(&issue_url)
        .json(json!({ "release_id": release_id(&release) }))
        .acting_as(&acme.owner)
        .await
        .assert_ok();
    set_status(&app, &acme, &release, "Code freeze").await;
    let first_day = laravel::now().date();

    let web_reply = reported(&app, &acme, "web", "live").await;
    assert_eq!(web_reply["released"], false);
    app.travel(1.days());
    let second_day = laravel::now().date().to_string();
    let ios_reply = reported(&app, &acme, "ios", "live").await;

    assert_eq!(ios_reply["released"], true);
    assert_eq!(ios_reply["release"]["status"], "Released");
    let detail = read(&app, &acme, &release).await;
    assert_eq!(detail["release"]["released_on"], second_day.as_str());
    for (app_id, day) in [(&acme.web, first_day.to_string()), (&ios, second_day)] {
        let history = versions(&app, &acme, app_id).await;
        assert_eq!(history.len(), 1);
        assert_eq!(history[0]["released_on"], day.as_str());
        assert_eq!(history[0]["release"], "3.2");
    }
    let moved = read(&app, &acme, &next).await;
    assert_eq!(moved["issues"][0]["issue_id"], issue["issue_id"]);
}

// Two reports at once write once.
// GIVEN web 3.2 as the only app of a planned release, and a held workspace lock
// WHEN the same live report is sent twice, the lock is released, and it is sent once more
// THEN there is one delivery activity, one version row and one release
#[laravel::test]
async fn repeated_reports_write_once(_app: Application) {
    let (observer, database_url) = committing().await;
    let app = app::configure()
        .for_testing(env!("CARGO_MANIFEST_DIR"))
        .with_env("DATABASE_URL", &database_url)
        .create();

    let exercise = Box::pin(async {
        let owner = a_user("racer@example.com").await;
        let _owner = CommittedRow::new(owner.id, "users", &database_url);
        let slug = slug_for(owner.id);
        let workspace = a_workspace(&owner, &slug).await;
        let workspace_id = workspace.id;
        let _workspace = CommittedRow::new(workspace_id, "workspaces", &database_url);
        let project = a_project(&app, &slug, &owner, "WEB").await;
        let path = format!("/api/workspaces/{slug}/projects/{}", text(&project, "project_id"));
        let web = an_app(&app, &owner, &path, "web").await;
        app.post(format!("{path}/releases"))
            .json(json!({ "version": "3.2", "apps": [{ "app_id": web }] }))
            .acting_as(&owner)
            .await
            .assert_created();
        let send = async || {
            app.post(format!("{path}/deliveries"))
                .json(json!({ "app": "web", "version": "3.2", "status": "live" }))
                .acting_as(&owner)
                .await
                .assert_ok()
                .json()
        };

        let mut lock = observer.begin().await.expect("a lock transaction");
        db::query!(lock, "SELECT id FROM workspaces WHERE id = {workspace_id} FOR UPDATE")
            .scalar::<Uuid>()
            .await
            .expect("the workspace lock");
        let release_lock = async {
            tokio::time::timeout(LOCK_TIMEOUT, async {
                loop {
                    let blocked = db::query!(
                        observer,
                        "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"
                    )
                    .scalar::<i64>()
                    .await
                    .expect("the number of waiting reports");
                    if blocked == Some(2) {
                        break;
                    }
                }
            })
            .await
            .expect("both reports wait for a lock");
            lock.commit().await.expect("the lock was released");
        };
        tokio::join!(send(), send(), release_lock);
        let repeated = send().await;

        assert_eq!(repeated["changed"], false);
        for kind in ["release.delivery_changed", "release.released"] {
            let count =
                db::query!("SELECT count(*) FROM activity WHERE workspace_id = {workspace_id} AND kind = {kind}")
                    .scalar::<i64>()
                    .await
                    .expect("a query");
            assert_eq!(count, Some(1), "{kind}");
        }
        let versions = app
            .get(format!("{path}/apps/{web}/versions"))
            .acting_as(&owner)
            .await
            .assert_ok()
            .json();
        assert_eq!(versions.as_array().expect("versions").len(), 1);
    });
    app.scope(async || exercise.await).await;
}

// A category word keeps its meaning after a rename.
// GIVEN web, whose live status a person renamed to Active
// WHEN CI reports web 3.2 as active
// THEN it is Deploying and the release is not released
#[laravel::test]
async fn a_category_word_ignores_a_status_of_another_category(app: Application) {
    let acme = acme(&app).await;
    a_release(&app, &acme, "3.2", &[&acme.web], None).await;
    let statuses = format!("{}/apps/{}/delivery-statuses", acme.path, acme.web);
    let rows = read(&app, &acme, &statuses).await;
    let live = rows
        .as_array()
        .expect("delivery statuses")
        .iter()
        .find(|status| status["category"] == "live")
        .expect("a live status");
    app.patch(format!("{statuses}/{}", text(live, "delivery_status_id")))
        .json(json!({ "name": "Active" }))
        .acting_as(&acme.owner)
        .await
        .assert_ok();

    let reply = reported(&app, &acme, "web", "active").await;

    assert_eq!(
        (&reply["status"], &reply["released"]),
        (&json!("Deploying"), &json!(false))
    );
}

// A late report does not bring an old version back.
// GIVEN release 3.2 released by web's live report, and web 3.3 live after it
// WHEN CI reports web 3.2 failed and then live
// THEN the delivery changes and the live version stays 3.3
#[laravel::test]
async fn a_late_report_keeps_the_live_version(app: Application) {
    let acme = acme(&app).await;
    a_release(&app, &acme, "3.2", &[&acme.web], None).await;
    reported(&app, &acme, "web", "live").await;
    app.post(format!("{}/apps/{}/versions", acme.path, acme.web))
        .json(json!({ "version": "3.3" }))
        .acting_as(&acme.owner)
        .await
        .assert_ok();

    reported(&app, &acme, "web", "failed").await;
    assert_eq!(reported(&app, &acme, "web", "live").await["changed"], true);

    let apps = read(&app, &acme, &format!("{}/apps", acme.path)).await;
    assert_eq!(apps[0]["live_version"], "3.3");
}

// Only the step into live releases, and nothing reopens a release.
// GIVEN release 3.2 released by web's live report
// WHEN web then fails, a person reopens it, and only the link of a live delivery changes
// THEN it stays released after the failure and stays open until web goes live again
// AND removing the only app that is not live leaves another release open, which can be canceled and trashed
#[laravel::test]
async fn only_a_new_live_app_releases(app: Application) {
    let acme = acme(&app).await;
    let release = a_release(&app, &acme, "3.2", &[&acme.web], None).await;
    reported(&app, &acme, "web", "live").await;

    let failed = reported(&app, &acme, "web", "failed").await;
    assert_eq!(failed["release"]["status"], "Released");
    assert_eq!(versions(&app, &acme, &acme.web).await.len(), 1);

    set_status(&app, &acme, &release, "Code freeze").await;
    assert_eq!(reported(&app, &acme, "web", "live").await["released"], true);
    set_status(&app, &acme, &release, "Code freeze").await;
    let linked = json!({ "app": "web", "version": "3.2", "status": "live", "url": "https://ci.example.com/2" });
    let linked = report(&app, &acme, linked).await.assert_ok().json();
    assert_eq!((&linked["changed"], &linked["released"]), (&json!(true), &json!(false)));

    let ios = an_app(&app, &acme.owner, &acme.path, "ios").await;
    let other = a_release(&app, &acme, "4.0", &[&acme.web, &ios], None).await;
    let body = json!({ "app": "web", "version": "3.2", "status": "live", "release": "4.0" });
    report(&app, &acme, body).await.assert_ok();
    let detail = app
        .patch(&other)
        .json(json!({ "apps": [{ "app_id": acme.web, "version": "3.2" }] }))
        .acting_as(&acme.owner)
        .await
        .assert_ok()
        .json();
    assert_eq!(detail["release"]["stage"], "planning");
    set_status(&app, &acme, &other, "Canceled").await;
    app.delete(&other).acting_as(&acme.owner).await.assert_status(204);
    let apps = read(&app, &acme, &format!("{}/apps", acme.path)).await;
    assert_eq!(apps[1]["live_version"], "3.2");
}

// GIVEN a project whose Released status is gone, so releasing fails
// WHEN CI reports the only app live
// THEN the reply is 500 and no delivery, version or activity is kept
#[laravel::test]
async fn a_failed_release_keeps_nothing_of_the_report(app: Application) {
    let acme = acme(&app).await;
    let release = a_release(&app, &acme, "3.2", &[&acme.web], None).await;
    db::query!("DELETE FROM release_statuses WHERE category = 'released'")
        .statement()
        .await
        .expect("a delete");
    let before = read(&app, &acme, &release).await;

    let body = json!({ "app": "web", "version": "3.2", "status": "live" });
    report(&app, &acme, body).await.assert_status(500);

    assert_eq!(read(&app, &acme, &release).await["release"], before["release"]);
    assert_eq!(versions(&app, &acme, &acme.web).await.len(), 0);
    assert_eq!(activity_count("release.delivery_changed").await, 0);
}

// GIVEN release 3.2 with web
// WHEN each kind of caller reports, over REST and MCP, and one caller reports 61 times in a minute
// THEN a member and a write key pass, a read key gets 403, another project or workspace 404
// AND the 61st report gets 429
#[laravel::test]
async fn a_report_needs_write_access_to_the_project(app: Application) {
    app.freeze_time();
    let acme = acme(&app).await;
    a_release(&app, &acme, "3.2", &[&acme.web], None).await;
    let url = format!("{}/deliveries", acme.path);
    let body = json!({ "app": "web", "version": "3.2", "status": "active" });
    let read_token = an_api_key(&app, &acme.owner, "read").await;
    let other = a_project(&app, "acme", &acme.owner, "OPS").await;
    let limited = app
        .post("/api/workspaces/acme/connections")
        .json(json!({ "name": "OPS", "scope": "write", "project_ids": [other["project_id"]] }))
        .acting_as(&acme.owner)
        .await
        .assert_created()
        .json();
    let limited = text(&limited, "token");
    let outsider = a_user("outsider@example.com").await;
    a_workspace(&outsider, "globex").await;
    let arguments = json!({ "project": "WEB", "app": "web", "version": "3.2", "status": "failed" });

    app.post(&url)
        .json(body.clone())
        .acting_as(&acme.owner)
        .await
        .assert_ok();
    app.post(&url)
        .json(body.clone())
        .token(&read_token)
        .await
        .assert_status(403);
    app.post(&url)
        .json(body.clone())
        .token(&limited)
        .await
        .assert_not_found();
    app.post(&url)
        .json(body.clone())
        .acting_as(&outsider)
        .await
        .assert_not_found();
    app.post(url.replace("/acme/", "/globex/"))
        .json(body.clone())
        .acting_as(&outsider)
        .await
        .assert_not_found();
    let written = mcp::tool(&app, &acme.token, "delivery_report", arguments.clone()).await;
    assert_eq!(written["structuredContent"]["status"], "Failed");
    mcp::failure_text(&mcp::tool(&app, &read_token, "delivery_report", arguments.clone()).await);
    mcp::failure_text(&mcp::tool(&app, &limited, "delivery_report", arguments).await);

    // The member's report and the two writes above already count against the owner.
    for _ in 2..REPORTS_PER_MINUTE {
        report(&app, &acme, body.clone()).await.assert_ok();
    }
    report(&app, &acme, body).await.assert_status(429);
}

// GIVEN release 3.2 with web
// WHEN a url is not http or https or is too long, and a person changes the delivery on the page
// THEN bad urls get 422, a missing url keeps the link and null clears it
// AND a status of another app gets 422, a canceled release 409 and a trashed one 404
#[laravel::test]
async fn a_delivery_link_and_status_are_checked(app: Application) {
    let acme = acme(&app).await;
    let ios = an_app(&app, &acme.owner, &acme.path, "ios").await;
    let release = a_release(&app, &acme, "3.2", &[&acme.web, &ios], None).await;
    let long = format!("https://ci.example.com/{}", "a".repeat(URL_LENGTH));
    for url in ["ftp://ci.example.com", "javascript:alert(1)", long.as_str()] {
        let body = json!({ "app": "web", "version": "3.2", "status": "active", "url": url });
        report(&app, &acme, body)
            .await
            .assert_unprocessable()
            .assert_invalid(&["url"]);
    }
    let status_of = async |app_id: &str, name: &str| {
        db::query!("SELECT id::text FROM delivery_statuses WHERE app_id = {app_id}::uuid AND name = {name}")
            .scalar::<String>()
            .await
            .expect("a query")
            .expect("a status")
    };
    let delivery = format!("{release}/apps/{}/delivery", acme.web);
    let patch = async |body: Value| app.patch(&delivery).json(body).acting_as(&acme.owner).await;
    let active = status_of(&acme.web, "Deploying").await;
    let failed = status_of(&acme.web, "Failed").await;
    let link = |detail: Value| {
        let apps = detail["release"]["apps"].as_array().expect("apps");
        let row = apps.iter().find(|row| row["app_id"] == acme.web.as_str()).expect("web");
        row["delivery_url"].clone()
    };

    let linked = patch(json!({ "status_id": active, "url": "https://ci.example.com/1" })).await;
    assert_eq!(link(linked.assert_ok().json()), "https://ci.example.com/1");
    let kept = patch(json!({ "status_id": failed })).await;
    assert_eq!(link(kept.assert_ok().json()), "https://ci.example.com/1");
    let cleared = patch(json!({ "status_id": failed, "url": null })).await;
    assert_eq!(link(cleared.assert_ok().json()), Value::Null);
    patch(json!({ "status_id": status_of(&ios, "Failed").await }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["status_id"]);
    set_status(&app, &acme, &release, "Canceled").await;
    patch(json!({ "status_id": active })).await.assert_status(409);
    app.delete(&release).acting_as(&acme.owner).await.assert_status(204);
    patch(json!({ "status_id": active })).await.assert_not_found();
}
