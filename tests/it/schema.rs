#[path = "../../database/migrations/0001_01_01_000053_create_release_statuses.rs"]
mod release_status_migration;

#[path = "../../database/migrations/0001_01_01_000055_merge_release_notes.rs"]
mod release_notes_migration;

#[path = "../../database/migrations/0001_01_01_000056_create_delivery_statuses.rs"]
mod delivery_status_migration;

#[path = "../../database/migrations/0001_01_01_000057_add_release_comments.rs"]
mod release_comment_migration;

use app::actions::deliveries::{DeliveryPreset, create_delivery_statuses};
use app::models::{
    Activity, AgentMemory, AgentMemoryKind, App, CodeHost, CodeHostKind, CodeHostState, Comment, Connection, Epic,
    File, Hue, Issue, IssueType, Label, OauthClient, OauthCode, Page, Project, Release, ReleaseStage, ReleaseStatus,
    Repository, Runner, Status, StatusCategory, User, UserKind, Workspace, WorkspaceMember,
};
use laravel::db::{self, Json};
use laravel::model::create;
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use laravel::time::civil::Date;
use serde_json::{Value, json};

async fn a_user(email: &str) -> User {
    create!(User { name: "Ada", email }).await.expect("a valid user")
}

async fn a_workspace(slug: &str) -> Workspace {
    create!(Workspace { name: "Acme", slug })
        .await
        .expect("a valid workspace")
}

async fn a_project(workspace: &Workspace, key: &str) -> Project {
    create!(Project {
        workspace_id: workspace.id,
        key,
        name: "Payments",
        hue: Hue::Blue
    })
    .await
    .expect("a valid project")
}

async fn a_status(project: &Project, name: &str, category: StatusCategory) -> laravel::Result<Status> {
    create!(Status {
        project_id: project.id,
        name,
        category,
        sort_order: 1.0
    })
    .await
}

async fn an_issue(project: &Project, status: &Status, number: i32, reporter: &User) -> laravel::Result<Issue> {
    create!(Issue {
        workspace_id: project.workspace_id,
        project_id: project.id,
        number,
        r#type: IssueType::Task,
        title: "Fix it",
        status_id: status.id,
        reporter_id: reporter.id
    })
    .await
}

async fn a_label(workspace: &Workspace, project_id: Option<Uuid>, name: &str) -> laravel::Result<Label> {
    create!(Label {
        workspace_id: workspace.id,
        project_id,
        name,
        hue: Hue::Red
    })
    .await
}

// A repository path must name an owner and a repository.
// GIVEN the GitHub code host "acme"
// WHEN a repository is inserted with the path "api"
// THEN the database rejects it.
#[laravel::test]
async fn a_repository_without_an_owner_in_its_path_is_rejected(_app: Application) {
    let workspace = a_workspace("acme").await;
    let host = create!(CodeHost {
        workspace_id: workspace.id,
        kind: CodeHostKind::Github,
        state: CodeHostState::Active,
        account_id: "1",
        account_name: "acme",
        installation_id: "2",
    })
    .await
    .expect("a valid code host");

    let result = create!(Repository {
        workspace_id: workspace.id,
        code_host_id: host.id,
        host_repository_id: 2_i64,
        path: "api",
    })
    .await;

    assert!(result.unwrap_err().to_string().contains("repositories_path_check"));
}

// A role outside the three never reaches the table.
// GIVEN a user and a workspace
// WHEN a membership is inserted with the role `boss`
// THEN the insert fails
#[laravel::test]
async fn a_member_with_an_unknown_role_is_rejected(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);

    let result = create!(WorkspaceMember {
        workspace_id: workspace.id,
        user_id: user.id,
        role: "boss"
    })
    .await;

    assert!(result.is_err());
}

// A user joins a workspace once.
// GIVEN a user who is a member of a workspace
// WHEN the same membership is inserted again
// THEN the insert fails
#[laravel::test]
async fn a_user_cannot_join_the_same_workspace_twice(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    create!(WorkspaceMember {
        workspace_id: workspace.id,
        user_id: user.id,
        role: "owner"
    })
    .await
    .expect("the first membership");

    let result = create!(WorkspaceMember {
        workspace_id: workspace.id,
        user_id: user.id,
        role: "member"
    })
    .await;

    assert!(result.is_err());
}

// Emails are unique and lowercase.
// GIVEN a user with an email
// WHEN another user takes the same email, or an email with capitals
// THEN both inserts fail
#[laravel::test]
async fn an_email_is_unique_and_lowercase(_app: Application) {
    a_user("ada@example.com").await;

    assert!(
        create!(User {
            name: "Bob",
            email: "ada@example.com"
        })
        .await
        .is_err()
    );
    assert!(
        create!(User {
            name: "Bob",
            email: "Bob@Example.com"
        })
        .await
        .is_err()
    );
}

// An issue number is taken once per project.
// GIVEN issue 1 in project PAY
// WHEN issue 1 is inserted again in PAY, and in project API
// THEN the first insert fails and the second works
#[laravel::test]
async fn issue_numbers_are_unique_per_project(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let (pay, api) = (a_project(&workspace, "PAY").await, a_project(&workspace, "API").await);
    let pay_status = a_status(&pay, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");
    let api_status = a_status(&api, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");
    an_issue(&pay, &pay_status, 1, &user).await.expect("the first issue");

    assert!(an_issue(&pay, &pay_status, 1, &user).await.is_err());
    an_issue(&api, &api_status, 1, &user)
        .await
        .expect("the same number elsewhere");
}

// An issue stays within its own project's statuses.
// GIVEN a status in project API
// WHEN an issue in project PAY uses it
// THEN the insert fails
#[laravel::test]
async fn an_issue_cannot_use_another_projects_status(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let (pay, api) = (a_project(&workspace, "PAY").await, a_project(&workspace, "API").await);
    let foreign = a_status(&api, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");

    assert!(an_issue(&pay, &foreign, 1, &user).await.is_err());
}

// An issue stays within its own workspace.
// GIVEN project API in workspace "beta"
// WHEN an issue claims workspace "acme" and project API
// THEN the insert fails
#[laravel::test]
async fn an_issue_cannot_point_at_a_project_in_another_workspace(_app: Application) {
    let (user, acme, beta) = (
        a_user("ada@example.com").await,
        a_workspace("acme").await,
        a_workspace("beta").await,
    );
    let api = a_project(&beta, "API").await;
    let status = a_status(&api, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");

    let result = create!(Issue {
        workspace_id: acme.id,
        project_id: api.id,
        number: 1,
        r#type: IssueType::Bug,
        title: "Fix it",
        status_id: status.id,
        reporter_id: user.id
    })
    .await;

    assert!(result.is_err());
}

// A project has one duplicate status.
// GIVEN project PAY with a duplicate status
// WHEN a second duplicate status is added to PAY, and one to project API
// THEN the first insert fails and the second works
#[laravel::test]
async fn a_project_can_have_only_one_duplicate_status(_app: Application) {
    let workspace = a_workspace("acme").await;
    let (pay, api) = (a_project(&workspace, "PAY").await, a_project(&workspace, "API").await);
    a_status(&pay, "Duplicate", StatusCategory::Duplicate)
        .await
        .expect("the first duplicate status");

    assert!(a_status(&pay, "Dupe", StatusCategory::Duplicate).await.is_err());
    a_status(&api, "Duplicate", StatusCategory::Duplicate)
        .await
        .expect("a duplicate status elsewhere");
}

// Label names are unique within their scope, ignoring case.
// GIVEN the workspace label "Bug" and the label "Ui" in project PAY
// WHEN "bug" is added to the workspace, "ui" to PAY, then "Ui" to project API and "Bug" to PAY
// THEN the first two inserts fail and the last two work
#[laravel::test]
async fn label_names_are_unique_per_scope(_app: Application) {
    let workspace = a_workspace("acme").await;
    let (pay, api) = (a_project(&workspace, "PAY").await, a_project(&workspace, "API").await);
    a_label(&workspace, None, "Bug").await.expect("a workspace label");
    a_label(&workspace, Some(pay.id), "Ui").await.expect("a project label");

    assert!(a_label(&workspace, None, "bug").await.is_err());
    assert!(a_label(&workspace, Some(pay.id), "ui").await.is_err());
    a_label(&workspace, Some(api.id), "Ui")
        .await
        .expect("the same name in another project");
    a_label(&workspace, Some(pay.id), "Bug")
        .await
        .expect("the same name as a workspace label");
}

// An agent acts for a human, never for itself.
// GIVEN a user and a workspace
// WHEN activity is recorded with the same user as actor and as on_behalf_of
// THEN the insert fails
#[laravel::test]
async fn activity_cannot_be_on_behalf_of_its_own_actor(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let project = a_project(&workspace, "PAY").await;
    let epic = an_epic(&project, "Sync", None, None).await.expect("an epic");

    let result = create!(Activity {
        workspace_id: workspace.id,
        epic_id: epic.id,
        actor_id: user.id,
        on_behalf_of: user.id,
        kind: "issue.created"
    })
    .await;

    assert!(result.is_err());
}

// An activity row is about an issue or an epic, never both and never neither.
// GIVEN an issue and an epic of one workspace
// WHEN activity is recorded with both ids, with neither, and with only one of them
// THEN the first two inserts fail and the last two succeed
#[laravel::test]
async fn activity_has_exactly_one_subject(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let project = a_project(&workspace, "PAY").await;
    let status = a_status(&project, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");
    let issue = an_issue(&project, &status, 1, &user).await.expect("an issue");
    let epic = an_epic(&project, "Sync", None, None).await.expect("an epic");

    let both = create!(Activity {
        workspace_id: workspace.id,
        issue_id: issue.id,
        epic_id: epic.id,
        actor_id: user.id,
        kind: "x"
    })
    .await;
    let neither = create!(Activity {
        workspace_id: workspace.id,
        actor_id: user.id,
        kind: "x"
    })
    .await;
    let issue_only = create!(Activity {
        workspace_id: workspace.id,
        issue_id: issue.id,
        actor_id: user.id,
        kind: "x"
    })
    .await;
    let epic_only = create!(Activity {
        workspace_id: workspace.id,
        epic_id: epic.id,
        actor_id: user.id,
        kind: "x"
    })
    .await;

    assert!(both.is_err());
    assert!(neither.is_err());
    assert!(issue_only.is_ok());
    assert!(epic_only.is_ok());
}

// A status with issues cannot be deleted.
// GIVEN a status that an issue uses, and a second status in the same project
// WHEN the first status is deleted, then the issue moves to the second status and it is deleted again
// THEN the first delete fails and the second works
#[laravel::test]
async fn a_status_in_use_cannot_be_deleted(app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let project = a_project(&workspace, "PAY").await;
    let todo = a_status(&project, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");
    let done = a_status(&project, "Done", StatusCategory::Completed)
        .await
        .expect("a status");
    let issue = an_issue(&project, &todo, 1, &user).await.expect("an issue");
    let (todo_id, done_id, issue_id) = (todo.id, done.id, issue.id);

    let blocked = db::query!("DELETE FROM statuses WHERE id = {todo_id}")
        .statement()
        .await;
    assert!(blocked.is_err());

    db::query!("UPDATE issues SET status_id = {done_id} WHERE id = {issue_id}")
        .statement()
        .await
        .expect("the issue moves");
    db::query!("DELETE FROM statuses WHERE id = {todo_id}")
        .statement()
        .await
        .expect("the status is deleted");

    app.assert_database_count("statuses", 1).await;
}

async fn an_oauth_client(id: &str, redirect_uris: Vec<String>) -> laravel::Result<OauthClient> {
    create!(OauthClient {
        id,
        name: "CLI",
        redirect_uris: Json(redirect_uris)
    })
    .await
}

// Removing a user detaches what points at them.
// GIVEN an agent created by a person and delegated an issue
// WHEN the agent and the person are deleted
// THEN the delete works and the issue stays with no delegate
#[laravel::test]
async fn deleting_an_agent_clears_the_delegate(_app: Application) {
    let ada = a_user("ada@example.com").await;
    let agent = create!(User {
        name: "Bot",
        email: "bot@example.com",
        kind: UserKind::Agent
    })
    .await
    .expect("an agent");
    let workspace = a_workspace("acme").await;
    let project = a_project(&workspace, "PAY").await;
    let status = a_status(&project, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");
    let issue = an_issue(&project, &status, 1, &ada).await.expect("an issue");
    let (issue_id, agent_id) = (issue.id, agent.id);
    db::query!("UPDATE issues SET delegate_id = {agent_id} WHERE id = {issue_id}")
        .statement()
        .await
        .expect("the issue is delegated");

    db::query!("DELETE FROM users WHERE id = {agent_id}")
        .statement()
        .await
        .expect("the agent is deleted");

    let issue = Issue::find(issue_id).await.expect("a query").expect("the issue stays");
    assert_eq!(issue.delegate_id, None);
}

// A connection grants read or write.
// GIVEN a member
// WHEN a connection is inserted with the scope `admin`
// THEN the insert fails
#[laravel::test]
async fn a_connection_scope_is_read_or_write(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);

    let result = create!(Connection {
        workspace_id: workspace.id,
        user_id: user.id,
        scope: "admin",
        secret_hash: vec![1]
    })
    .await;

    assert!(result.is_err());
}

async fn an_agent_member(workspace: &Workspace, email: &str) -> User {
    let agent = create!(User {
        name: "Bot",
        email,
        kind: UserKind::Agent
    })
    .await
    .expect("an agent");
    create!(WorkspaceMember {
        workspace_id: workspace.id,
        user_id: agent.id,
        role: "member"
    })
    .await
    .expect("a membership");
    agent
}

async fn a_runner(workspace: &Workspace, agent: &User, name: &str, status: &str) -> laravel::Result<Runner> {
    create!(Runner {
        workspace_id: workspace.id,
        user_id: agent.id,
        name,
        status,
        status_changed_at: laravel::time::Timestamp::now()
    })
    .await
}

// A runner is online or disconnected, and only a disconnected one has a reason.
// GIVEN an agent member
// WHEN runners are inserted with status `busy`, online with a reason, and disconnected with a 124-character reason
// THEN each insert fails, and disconnected with a 123-character reason is saved
#[laravel::test]
async fn a_runner_status_and_reason_follow_the_rules(_app: Application) {
    let workspace = a_workspace("acme").await;
    let agent = an_agent_member(&workspace, "bot@example.com").await;
    let (workspace_id, user_id) = (workspace.id, agent.id);
    let insert = |name: &'static str, status: &'static str, reason: String| async move {
        db::query!(
            "INSERT INTO runners (id, workspace_id, user_id, name, status, status_reason, status_changed_at) \
             VALUES (gen_random_uuid(), {workspace_id}, {user_id}, {name}, {status}, {reason}, now())"
        )
        .statement()
        .await
    };

    assert!(a_runner(&workspace, &agent, "a", "busy").await.is_err());
    assert!(insert("b", "online", "why".into()).await.is_err());
    assert!(insert("c", "disconnected", "x".repeat(124)).await.is_err());
    assert!(insert("d", "disconnected", "x".repeat(123)).await.is_ok());
}

async fn an_epic(project: &Project, title: &str, start: Option<&str>, target: Option<&str>) -> laravel::Result<Epic> {
    let date = |text: &str| text.parse::<Date>().expect("a date");

    create!(Epic {
        workspace_id: project.workspace_id,
        project_id: project.id,
        title,
        start_date: start.map(date),
        target_date: target.map(date),
        hue: Hue::Green,
        created_at: laravel::time::Timestamp::now(),
        updated_at: laravel::time::Timestamp::now()
    })
    .await
}

// An issue joins only an epic of its own project.
// GIVEN an epic in one project and an issue in another
// WHEN the issue's epic_id is set to that epic, then to an epic of its own project
// THEN the first update fails and the second works
#[laravel::test]
async fn an_issue_cannot_join_an_epic_of_another_project(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let project = a_project(&workspace, "PAY").await;
    let other = a_project(&workspace, "OPS").await;
    let status = a_status(&project, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");
    let issue = an_issue(&project, &status, 1, &user).await.expect("an issue");
    let foreign_epic = an_epic(&other, "Launch", None, None).await.expect("an epic");
    let own_epic = an_epic(&project, "Launch", None, None).await.expect("an epic");
    let issue_id = issue.id;
    let (foreign_epic_id, own_epic_id) = (foreign_epic.id, own_epic.id);

    let foreign = db::query!("UPDATE issues SET epic_id = {foreign_epic_id} WHERE id = {issue_id}")
        .statement()
        .await;
    let own = db::query!("UPDATE issues SET epic_id = {own_epic_id} WHERE id = {issue_id}")
        .statement()
        .await;

    assert!(foreign.is_err());
    assert!(own.is_ok());
}

async fn a_memory(project: &Project, author: &User, text: &str, epic: Option<&Epic>) -> laravel::Result<AgentMemory> {
    create!(AgentMemory {
        workspace_id: project.workspace_id,
        project_id: project.id,
        kind: AgentMemoryKind::Decision,
        text,
        author_id: author.id,
        source_epic_id: epic.map(|epic| epic.id)
    })
    .await
}

// A memory has at most one source, and a deleted source leaves the memory.
// GIVEN a memory from an epic
// WHEN it also gets a source issue, and then the epic is deleted
// THEN the double source fails, and the memory stays with no source
#[laravel::test]
async fn a_memory_has_one_source_that_may_vanish(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let project = a_project(&workspace, "PAY").await;
    let epic = an_epic(&project, "Launch", None, None).await.expect("an epic");
    let memory = a_memory(&project, &user, "Ship it", Some(&epic))
        .await
        .expect("a memory");
    let (memory_id, epic_id) = (memory.id, epic.id);

    let status = a_status(&project, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");
    let issue = an_issue(&project, &status, 1, &user).await.expect("an issue");
    let issue_id = issue.id;
    let both = db::query!("UPDATE agent_memories SET source_issue_id = {issue_id} WHERE id = {memory_id}")
        .statement()
        .await;
    db::query!("DELETE FROM epics WHERE id = {epic_id}")
        .statement()
        .await
        .expect("the epic is deleted");

    assert!(both.is_err());
    let kept = AgentMemory::find(memory_id)
        .await
        .expect("a query")
        .expect("the memory stays");
    assert_eq!(kept.source_epic_id, None);
}

async fn a_page(
    workspace: &Workspace,
    project_id: Option<Uuid>,
    author: &User,
    title: &str,
    body: &str,
) -> laravel::Result<Page> {
    create!(Page {
        workspace_id: workspace.id,
        project_id,
        title,
        body,
        version: 1,
        discardable: false,
        author_id: author.id,
        created_at: laravel::time::Timestamp::now(),
        updated_at: laravel::time::Timestamp::now()
    })
    .await
}

async fn a_page_under(workspace: &Workspace, parent_id: Option<Uuid>, author: &User) -> laravel::Result<Page> {
    create!(Page {
        workspace_id: workspace.id,
        project_id: None::<Uuid>,
        parent_id,
        title: "Subpage",
        version: 1,
        discardable: false,
        author_id: author.id,
        created_at: laravel::time::Timestamp::now(),
        updated_at: laravel::time::Timestamp::now()
    })
    .await
}

// N-AC-1
// A page sits under a page of its own workspace, and never under itself.
// GIVEN a page in workspace "acme" and a page in workspace "globex"
// WHEN a page of "acme" is inserted under each, and a page is made its own parent
// THEN only the insert under the "acme" page is saved
// AND the self-parent update fails
#[laravel::test]
async fn a_parent_is_a_page_of_the_same_workspace_and_not_the_page_itself(_app: Application) {
    let (user, other_user) = (a_user("ada@example.com").await, a_user("bob@example.com").await);
    let (workspace, other) = (a_workspace("acme").await, a_workspace("globex").await);
    let parent = a_page_under(&workspace, None, &user).await.expect("a parent");
    let foreign = a_page_under(&other, None, &other_user).await.expect("a foreign page");

    let child = a_page_under(&workspace, Some(parent.id), &user).await;
    let abroad = a_page_under(&workspace, Some(foreign.id), &user).await;
    let child_id = child.as_ref().expect("a child").id;
    let own_parent = db::query!("UPDATE pages SET parent_id = id WHERE id = {child_id}")
        .statement()
        .await;

    assert!(abroad.is_err());
    assert!(own_parent.is_err());
}

// N-AC-1
// A page deletes with its subpages.
// GIVEN a page with a subpage and a sub-subpage
// WHEN the page is deleted
// THEN all three rows are gone
#[laravel::test]
async fn deleting_a_page_deletes_its_subtree(app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let parent = a_page_under(&workspace, None, &user).await.expect("a parent");
    let child = a_page_under(&workspace, Some(parent.id), &user).await.expect("a child");
    a_page_under(&workspace, Some(child.id), &user)
        .await
        .expect("a grandchild");

    Page::query()
        .filter(Page::id.eq(parent.id))
        .delete()
        .await
        .expect("a delete");

    app.assert_database_empty("pages").await;
}

// A page lives only in a project of its own workspace.
// GIVEN a project in workspace "acme"
// WHEN a page of workspace "globex" is inserted in that project
// THEN the insert fails
#[laravel::test]
async fn a_page_cannot_live_in_another_workspaces_project(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let other = a_workspace("globex").await;
    let project = a_project(&workspace, "PAY").await;

    assert!(a_page(&other, Some(project.id), &user, "Notes", "").await.is_err());
    assert!(a_page(&workspace, Some(project.id), &user, "Notes", "").await.is_ok());
}

// Deleting a page removes what hangs on it and keeps its files.
// GIVEN a page with a favorite, an epic attachment and a file
// WHEN the page is deleted
// THEN the favorite and the attachment are gone
// AND the file stays with no page
#[laravel::test]
async fn deleting_a_page_drops_favorites_and_attachments_and_clears_files(app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let project = a_project(&workspace, "PAY").await;
    let epic = an_epic(&project, "Launch", None, None).await.expect("an epic");
    let page = a_page(&workspace, Some(project.id), &user, "Notes", "")
        .await
        .expect("a page");
    let file = create!(File {
        workspace_id: workspace.id,
        page_id: Some(page.id),
        uploader_id: user.id,
        disk: "local",
        path: "files/a.png",
        name: "a.png",
        mime: "image/png",
        size: 10
    })
    .await
    .expect("a file row");
    let (user_id, workspace_id, page_id, epic_id, file_id) = (user.id, workspace.id, page.id, epic.id, file.id);
    db::query!(
        "INSERT INTO page_favorites (user_id, page_id, workspace_id, created_at) \
         VALUES ({user_id}, {page_id}, {workspace_id}, now())"
    )
    .statement()
    .await
    .expect("a favorite");
    db::query!(
        "INSERT INTO epic_pages (epic_id, page_id, workspace_id, created_at) \
         VALUES ({epic_id}, {page_id}, {workspace_id}, now())"
    )
    .statement()
    .await
    .expect("an attachment");

    db::query!("DELETE FROM pages WHERE id = {page_id}")
        .statement()
        .await
        .expect("the page is deleted");

    app.assert_database_empty("page_favorites").await;
    app.assert_database_empty("epic_pages").await;
    let file = File::find(file_id).await.expect("a query").expect("the file stays");
    assert_eq!(file.page_id, None);
}

async fn a_link(
    workspace_id: Uuid,
    source: (Option<Uuid>, Option<Uuid>),
    target: (Option<Uuid>, Option<Uuid>),
) -> laravel::Result<()> {
    let (source_page_id, source_issue_id) = source;
    let (target_page_id, target_issue_id) = target;

    db::query!(
        "INSERT INTO links (workspace_id, source_page_id, source_issue_id, target_page_id, target_issue_id) \
         VALUES ({workspace_id}, {source_page_id}::uuid, {source_issue_id}::uuid, {target_page_id}::uuid, \
                 {target_issue_id}::uuid)"
    )
    .statement()
    .await?;

    Ok(())
}

// A link has one source and one target.
// GIVEN a page and an issue
// WHEN a link names two sources, or two targets, or no target
// THEN the database refuses each
// AND a link from the issue to the page is stored
#[laravel::test]
async fn a_link_has_one_source_and_one_target(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let project = a_project(&workspace, "PAY").await;
    let status = a_status(&project, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");
    let issue = an_issue(&project, &status, 1, &user).await.expect("an issue");
    let page = a_page(&workspace, None, &user, "Notes", "").await.expect("a page");
    let (page_id, issue_id) = (Some(page.id), Some(issue.id));

    let two_sources = a_link(workspace.id, (page_id, issue_id), (page_id, None)).await;
    let two_targets = a_link(workspace.id, (None, issue_id), (page_id, issue_id)).await;
    let no_target = a_link(workspace.id, (None, issue_id), (None, None)).await;
    let valid = a_link(workspace.id, (None, issue_id), (page_id, None)).await;

    assert!(two_sources.is_err());
    assert!(two_targets.is_err());
    assert!(no_target.is_err());
    assert!(valid.is_ok());
}

// An agent has one runner per workspace.
// GIVEN an agent member with a runner named laptop
// WHEN a second runner is created for the same agent, with another name
// THEN it is refused by the key
#[laravel::test]
async fn an_agent_has_one_runner_per_workspace(_app: Application) {
    let workspace = a_workspace("acme").await;
    let agent = an_agent_member(&workspace, "bot@example.com").await;

    a_runner(&workspace, &agent, "laptop", "online")
        .await
        .expect("a runner");

    assert!(a_runner(&workspace, &agent, "desktop", "online").await.is_err());
}

async fn a_session(workspace: &Workspace, agent: &User, status: &str, closed: bool) -> laravel::Result<()> {
    let (workspace_id, agent_id) = (workspace.id, agent.id);
    db::query!(
        "INSERT INTO agent_sessions (id, workspace_id, agent_id, started_by_id, title, status, last_activity_at, started_at, closed_at) \
         VALUES (gen_random_uuid(), {workspace_id}, {agent_id}, {agent_id}, 'Fix it', {status}, now(), now(), CASE WHEN {closed} THEN now() END)"
    )
    .statement()
    .await
    .map(|_| ())
}

// A session is closed exactly when it has a close time.
// GIVEN an agent member
// WHEN sessions are inserted as closed without closed_at, and as idle with closed_at
// THEN both fail, and closed with closed_at and idle without it are saved
#[laravel::test]
async fn a_session_is_closed_exactly_when_it_has_a_close_time(_app: Application) {
    let workspace = a_workspace("acme").await;
    let agent = an_agent_member(&workspace, "bot@example.com").await;

    assert!(a_session(&workspace, &agent, "closed", false).await.is_err());
    assert!(a_session(&workspace, &agent, "idle", true).await.is_err());
    assert!(a_session(&workspace, &agent, "closed", true).await.is_ok());
    assert!(a_session(&workspace, &agent, "idle", false).await.is_ok());
}

// Removing the person who granted a sign-in keeps what it created.
// GIVEN a connection and an OAuth code granted by a person
// WHEN that person is deleted
// THEN both rows stay with no granter
#[laravel::test]
async fn granted_by_is_set_null_when_the_granter_is_deleted(_app: Application) {
    let workspace = a_workspace("acme").await;
    let agent = an_agent_member(&workspace, "bot@example.com").await;
    let granter = a_user("granter@example.com").await;
    an_oauth_client("runner", vec![]).await.expect("a client");
    let connection = create!(Connection {
        workspace_id: workspace.id,
        user_id: agent.id,
        client_id: "runner",
        scope: "write",
        secret_hash: vec![1],
        granted_by: granter.id
    })
    .await
    .expect("a connection");
    let code = create!(OauthCode {
        kind: "authorization",
        code_hash: vec![1],
        client_id: "runner",
        granted_by: granter.id,
        expires_at: laravel::now().plus(1.minutes()).timestamp()
    })
    .await
    .expect("a code");
    let granter_id = granter.id;

    db::query!("DELETE FROM users WHERE id = {granter_id}")
        .statement()
        .await
        .expect("the granter is deleted");

    let connection = Connection::find(connection.id)
        .await
        .expect("a query")
        .expect("the connection stays");
    let code = OauthCode::find(code.id)
        .await
        .expect("a query")
        .expect("the code stays");
    assert_eq!(connection.granted_by, None);
    assert_eq!(code.granted_by, None);
}

async fn an_app(project: &Project, name: &str) -> laravel::Result<App> {
    create!(App {
        workspace_id: project.workspace_id,
        project_id: project.id,
        name
    })
    .await
}

async fn a_release_status(project: &Project, category: ReleaseStage) -> laravel::Result<ReleaseStatus> {
    let existing =
        ReleaseStatus::first_where(ReleaseStatus::project_id.eq(project.id) & ReleaseStatus::category.eq(category))
            .await?;
    if let Some(status) = existing {
        return Ok(status);
    }
    create!(ReleaseStatus {
        project_id: project.id,
        name: format!("{category:?}"),
        category,
        sort_order: 1.0
    })
    .await
}

async fn a_release(project: &Project, version: &str) -> laravel::Result<Release> {
    let status = a_release_status(project, ReleaseStage::Planning).await?;
    create!(Release {
        workspace_id: project.workspace_id,
        project_id: project.id,
        version,
        status_id: status.id,
        stage: ReleaseStage::Planning
    })
    .await
}

async fn runs(sql: String) -> bool {
    db::default_connection()
        .expect("a connection")
        .query(db::AssertSqlSafe(sql))
        .statement()
        .await
        .is_ok()
}

// An app name is taken once per project, in any letter case.
#[laravel::test]
async fn app_names_are_unique_per_project(_app: Application) {
    let workspace = a_workspace("acme").await;
    let (pay, ops) = (a_project(&workspace, "PAY").await, a_project(&workspace, "OPS").await);
    an_app(&pay, "Android").await.expect("the first app");

    assert!(an_app(&pay, "android").await.is_err());
    assert!(an_app(&ops, "Android").await.is_ok());
}

// A version is taken once per project among live releases.
#[laravel::test]
async fn a_live_release_version_is_unique_per_project(_app: Application) {
    let pay = a_project(&a_workspace("acme").await, "PAY").await;
    let first_id = a_release(&pay, "V1").await.expect("the first release").id;

    assert!(a_release(&pay, "v1").await.is_err());
    assert!(a_release(&pay, "v1\t").await.is_err());
    assert!(a_release(&pay, "\t").await.is_err());
    assert!(a_release(&pay, "\nv2").await.is_err());
    assert!(a_release(&pay, "v2\u{a0}").await.is_err());

    let canceled = a_release_status(&pay, ReleaseStage::Canceled)
        .await
        .expect("a status")
        .id;
    assert!(
        runs(format!(
            "UPDATE releases SET stage = 'canceled', status_id = '{canceled}' WHERE id = '{first_id}'"
        ))
        .await
    );
    assert!(a_release(&pay, "v1").await.is_ok());
}

// Activity about a release has no other subject; deleting the release clears its activity and issue links.
#[laravel::test]
async fn activity_has_one_subject_and_a_deleted_release_clears_its_links(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let project = a_project(&workspace, "PAY").await;
    let status = a_status(&project, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");
    let issue_id = an_issue(&project, &status, 1, &user).await.expect("an issue").id;
    let release_id = a_release(&project, "1.0").await.expect("a release").id;
    let (workspace_id, user_id) = (workspace.id, user.id);
    let log = |subjects: &str, ids: &str| {
        format!(
            "INSERT INTO activity (id, workspace_id, actor_id, kind, created_at, {subjects}) \
             VALUES (gen_random_uuid(), '{workspace_id}', '{user_id}', 'x', now(), {ids})"
        )
    };

    assert!(!runs(log("issue_id, release_id", &format!("'{issue_id}', '{release_id}'"))).await);
    assert!(runs(log("release_id", &format!("'{release_id}'"))).await);

    assert!(
        runs(format!(
            "UPDATE issues SET release_id = '{release_id}' WHERE id = '{issue_id}'"
        ))
        .await
    );
    assert!(runs(format!("DELETE FROM releases WHERE id = '{release_id}'")).await);

    let issue = Issue::find(issue_id).await.expect("a query").expect("the issue stays");
    let activity_left = Activity::query()
        .filter(Activity::release_id.eq(release_id))
        .exists()
        .await
        .expect("a query");
    assert_eq!(issue.release_id, None);
    assert!(!activity_left);
}

// Issues, release apps and app versions link only to rows of their own project.
#[laravel::test]
async fn rows_stay_in_their_project(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let (pay, ops) = (a_project(&workspace, "PAY").await, a_project(&workspace, "OPS").await);
    let status = a_status(&pay, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");
    let issue_id = an_issue(&pay, &status, 1, &user).await.expect("an issue").id;
    let pay_release = a_release(&pay, "1.0").await.expect("a release").id;
    let ops_release = a_release(&ops, "1.0").await.expect("a release").id;
    let pay_app = an_app(&pay, "Android").await.expect("an app").id;
    let ops_app = an_app(&ops, "Android").await.expect("an app").id;
    let (pay_id, user_id) = (pay.id, user.id);
    for (project_id, app_id) in [(pay_id, pay_app), (ops.id, ops_app)] {
        create_delivery_statuses(project_id, app_id, DeliveryPreset::Web)
            .await
            .expect("delivery statuses");
    }

    let issue_release = |release| format!("UPDATE issues SET release_id = '{release}' WHERE id = '{issue_id}'");
    let release_app = |release, app| {
        format!(
            "INSERT INTO release_apps (project_id, release_id, app_id, version, delivery_status_id) \
             SELECT '{pay_id}', '{release}', '{app}', '1.0', id FROM delivery_statuses \
             WHERE app_id = '{app}' AND category = 'pending'"
        )
    };
    let app_version = |app, release| {
        format!(
            "INSERT INTO app_versions (id, project_id, app_id, version, released_on, release_id, actor_id, created_at) \
             VALUES (gen_random_uuid(), '{pay_id}', '{app}', '1.0', current_date, '{release}', '{user_id}', now())"
        )
    };
    let cases = [
        (
            "an issue in another project's release",
            issue_release(ops_release),
            false,
        ),
        (
            "a release with another project's app",
            release_app(pay_release, ops_app),
            false,
        ),
        (
            "another project's release with an app",
            release_app(ops_release, pay_app),
            false,
        ),
        (
            "an app version of another project's app",
            app_version(ops_app, pay_release),
            false,
        ),
        (
            "an app version of another project's release",
            app_version(pay_app, ops_release),
            false,
        ),
        (
            "an issue in its own project's release",
            issue_release(pay_release),
            true,
        ),
        (
            "a release with its own project's app",
            release_app(pay_release, pay_app),
            true,
        ),
        (
            "an app version in its own project",
            app_version(pay_app, pay_release),
            true,
        ),
    ];

    for (description, sql, should_work) in cases {
        assert_eq!(runs(sql).await, should_work, "{description}");
    }
}

// Old release stages become statuses and nothing else about a release changes.
// GIVEN planned, in_progress, released and trashed canceled releases from before release statuses
// WHEN the migration runs
// THEN they are Planned, Planned, Released and Canceled
// AND their version, notes, dates, trash state and updated_at are as before
#[laravel::test]
async fn the_release_status_migration_keeps_every_release(_app: Application) {
    let project = a_project(&a_workspace("acme").await, "PAY").await;
    for undo in [
        "ALTER TABLE releases DROP COLUMN status_id",
        "DROP TABLE release_statuses",
        "ALTER TABLE releases DROP CONSTRAINT releases_stage_check",
        "ALTER TABLE releases ADD CONSTRAINT releases_stage_check \
         CHECK (stage IN ('planned', 'in_progress', 'released', 'canceled'))",
    ] {
        assert!(runs(undo.to_owned()).await, "{undo}");
    }
    let (workspace_id, project_id) = (project.workspace_id, project.id);
    db::query!(
        "INSERT INTO releases (id, workspace_id, project_id, version, stage, target_date, released_on, release_notes,
                               created_at, updated_at, deleted_at)
         SELECT gen_random_uuid(), {workspace_id}, {project_id}, version, stage, day::date, shipped::date, version,
                '2025-01-01Z', '2025-01-01Z', trashed::timestamptz
         FROM (VALUES ('1', 'planned', NULL, NULL, NULL), ('2', 'in_progress', '2025-02-01', NULL, NULL),
                      ('3', 'released', NULL, '2025-03-01', NULL), ('4', 'canceled', NULL, NULL, '2025-04-01Z'))
              AS old (version, stage, day, shipped, trashed)"
    )
    .statement()
    .await
    .expect("old releases");

    db::transaction(async |tx| release_status_migration::migrate(tx).await)
        .await
        .expect("the migration");

    let rows = db::query!(
        "SELECT jsonb_agg(jsonb_build_array(r.version, r.stage, s.name, r.release_notes, r.target_date, r.released_on,
                                            r.deleted_at IS NOT NULL, r.updated_at = '2025-01-01Z') ORDER BY r.version)
         FROM releases r JOIN release_statuses s ON s.id = r.status_id"
    )
    .scalar::<db::Json<Value>>()
    .await
    .expect("a query")
    .expect("rows");
    assert_eq!(
        rows.0,
        json!([
            ["1", "planning", "Planned", "1", null, null, false, true],
            ["2", "planning", "Planned", "2", "2025-02-01", null, false, true],
            ["3", "released", "Released", "3", null, "2025-03-01", false, true],
            ["4", "canceled", "Canceled", "4", null, null, true, true],
        ])
    );
}

// Team notes move into the release notes and no character is lost.
// GIVEN releases from before the merge with both texts, one of the two, and both at 100000 characters
// WHEN the migration runs
// THEN the body is the release notes, a "Team notes" heading and the team notes
// AND a single text stays as it is
// AND updated_at is as before
#[laravel::test]
async fn the_release_notes_migration_keeps_every_character(_app: Application) {
    let project = a_project(&a_workspace("acme").await, "PAY").await;
    for undo in [
        "ALTER TABLE releases ADD COLUMN notes text NOT NULL DEFAULT ''",
        "ALTER TABLE releases ADD CONSTRAINT releases_notes_check CHECK (char_length(notes) <= 100000)",
        "ALTER TABLE releases DROP CONSTRAINT releases_release_notes_check",
        "ALTER TABLE releases ADD CONSTRAINT releases_release_notes_check \
         CHECK (char_length(release_notes) <= 100000)",
    ] {
        assert!(runs(undo.to_owned()).await, "{undo}");
    }
    let (public, team) = ("p".repeat(100_000), "t".repeat(100_000));
    let cases = [
        ("1", "Plan", "Shipped"),
        ("2", "Plan", ""),
        ("3", "", "Shipped"),
        ("4", team.as_str(), public.as_str()),
    ];
    let status_id = a_release_status(&project, ReleaseStage::Planning)
        .await
        .expect("a status")
        .id;
    let (workspace_id, project_id) = (project.workspace_id, project.id);
    for (version, notes, release_notes) in cases {
        db::query!(
            "INSERT INTO releases (id, workspace_id, project_id, version, status_id, stage, notes, release_notes,
                                   created_at, updated_at)
             VALUES (gen_random_uuid(), {workspace_id}, {project_id}, {version}, {status_id}, 'planning', {notes},
                     {release_notes}, '2025-01-01Z', '2025-01-01Z')"
        )
        .statement()
        .await
        .expect("an old release");
    }

    db::transaction(async |tx| release_notes_migration::migrate(tx).await)
        .await
        .expect("the migration");

    let rows = db::query!(
        "SELECT jsonb_agg(jsonb_build_array(release_notes, updated_at = '2025-01-01Z') ORDER BY version)
         FROM releases"
    )
    .scalar::<db::Json<Value>>()
    .await
    .expect("a query")
    .expect("rows");
    assert_eq!(
        rows.0,
        json!([
            ["Shipped\n\n## Team notes\n\nPlan", true],
            ["Plan", true],
            ["Shipped", true],
            [format!("{public}\n\n## Team notes\n\n{team}"), true],
        ])
    );
}

// Existing apps get the web preset, and a release app is live only if its version row says so.
// GIVEN releases 1 and 2 from before delivery statuses, both with app Web
// AND version rows for release 1 with its version, and for release 2 with another version
// WHEN the migration runs
// THEN Web has the four web statuses, release 1 is Deployed and release 2 is Pending
// AND no version row is added and no release is touched
#[laravel::test]
async fn the_delivery_migration_marks_only_recorded_versions_live(_app: Application) {
    let user = a_user("ada@example.com").await;
    let project = a_project(&a_workspace("acme").await, "PAY").await;
    let web = an_app(&project, "Web").await.expect("an app").id;
    let (first, second) = (
        a_release(&project, "1").await.expect("a release").id,
        a_release(&project, "2").await.expect("a release").id,
    );
    for undo in [
        "ALTER TABLE release_apps DROP COLUMN delivery_status_id, DROP COLUMN delivery_url, DROP COLUMN delivered_at",
        "DROP TABLE delivery_statuses",
    ] {
        assert!(runs(undo.to_owned()).await, "{undo}");
    }
    let (project_id, user_id) = (project.id, user.id);
    for sql in [
        format!(
            "INSERT INTO release_apps (project_id, release_id, app_id, version) \
             VALUES ('{project_id}', '{first}', '{web}', '1.0'), ('{project_id}', '{second}', '{web}', '2.0')"
        ),
        format!(
            "INSERT INTO app_versions (id, project_id, app_id, version, released_on, release_id, actor_id, created_at) \
             VALUES (gen_random_uuid(), '{project_id}', '{web}', '1.0', current_date, '{first}', '{user_id}', now()), \
                    (gen_random_uuid(), '{project_id}', '{web}', '1.9', current_date, '{second}', '{user_id}', now())"
        ),
        "UPDATE releases SET updated_at = '2025-01-01Z'".to_owned(),
    ] {
        assert!(runs(sql.clone()).await, "{sql}");
    }

    db::transaction(async |tx| delivery_status_migration::migrate(tx).await)
        .await
        .expect("the migration");

    let rows = db::query!(
        "SELECT jsonb_build_array(
             (SELECT jsonb_agg(jsonb_build_array(name, category) ORDER BY name)
              FROM delivery_statuses WHERE app_id = {web}),
             (SELECT jsonb_agg(jsonb_build_array(r.version, s.name, r.updated_at = '2025-01-01Z') ORDER BY r.version)
              FROM release_apps a JOIN releases r ON r.id = a.release_id
              JOIN delivery_statuses s ON s.id = a.delivery_status_id),
             (SELECT count(*) FROM app_versions))"
    )
    .scalar::<db::Json<Value>>()
    .await
    .expect("a query")
    .expect("rows");
    assert_eq!(
        rows.0,
        json!([
            [
                ["Deployed", "live"],
                ["Deploying", "active"],
                ["Failed", "failed"],
                ["Pending", "pending"]
            ],
            [["1", "Deployed", true], ["2", "Pending", true]],
            2,
        ])
    );
}

// A comment is on an issue or on a release, never both or neither.
// GIVEN an issue and a release
// WHEN comments are inserted with one of them, both and neither
// THEN only the single-subject inserts work
#[laravel::test]
async fn a_comment_has_exactly_one_subject(_app: Application) {
    let user = a_user("ada@example.com").await;
    let project = a_project(&a_workspace("acme").await, "PAY").await;
    let status = a_status(&project, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");
    let issue_id = an_issue(&project, &status, 1, &user).await.expect("an issue").id;
    let release_id = a_release(&project, "1").await.expect("a release").id;

    for (issue_id, release_id, works) in [
        (Some(issue_id), None, true),
        (None, Some(release_id), true),
        (Some(issue_id), Some(release_id), false),
        (None, None, false),
    ] {
        let result = create!(Comment {
            workspace_id: project.workspace_id,
            issue_id,
            release_id,
            author_id: user.id,
            body: "Hello"
        })
        .await;

        assert_eq!(result.is_ok(), works, "{issue_id:?} {release_id:?}");
    }
}

// Existing issue comments are untouched.
// GIVEN a comment with a reply, a reaction, a file, a memory and a link from before release comments
// WHEN the migration runs
// THEN every one of them is as before
#[laravel::test]
async fn the_release_comment_migration_keeps_issue_comments(_app: Application) {
    let user = a_user("ada@example.com").await;
    let project = a_project(&a_workspace("acme").await, "PAY").await;
    let status = a_status(&project, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");
    let issue_id = an_issue(&project, &status, 1, &user).await.expect("an issue").id;
    let target_id = an_issue(&project, &status, 2, &user).await.expect("an issue").id;
    for undo in [
        "ALTER TABLE comments DROP COLUMN release_id CASCADE",
        "ALTER TABLE comments ALTER COLUMN issue_id SET NOT NULL",
    ] {
        assert!(runs(undo.to_owned()).await, "{undo}");
    }
    let (workspace_id, project_id, user_id) = (project.workspace_id, project.id, user.id);
    for sql in [
        format!(
            "WITH parent AS (
                 INSERT INTO comments (id, workspace_id, issue_id, author_id, body, created_at, updated_at)
                 VALUES (gen_random_uuid(), '{workspace_id}', '{issue_id}', '{user_id}', 'First', now(), now())
                 RETURNING id
             )
             INSERT INTO comments (id, workspace_id, issue_id, parent_id, author_id, body, created_at, updated_at)
             SELECT gen_random_uuid(), '{workspace_id}', '{issue_id}', id, '{user_id}', 'Reply', now(), now()
             FROM parent"
        ),
        format!(
            "INSERT INTO comment_reactions (comment_id, user_id, emoji, created_at)
             SELECT id, '{user_id}', 'x', now() FROM comments"
        ),
        format!(
            "INSERT INTO files (id, workspace_id, comment_id, uploader_id, disk, path, name, mime, size, created_at)
             SELECT gen_random_uuid(), '{workspace_id}', id, '{user_id}', 'local', 'files/' || id, 'a', 'text/plain', 1,
                    now()
             FROM comments"
        ),
        format!(
            "INSERT INTO agent_memories (id, workspace_id, project_id, kind, text, is_pinned, author_id,
                                         source_comment_id, created_at, updated_at)
             SELECT gen_random_uuid(), '{workspace_id}', '{project_id}', 'risk', 'Kept', false, '{user_id}', id,
                    now(), now()
             FROM comments"
        ),
        format!(
            "INSERT INTO links (workspace_id, source_comment_id, target_issue_id)
             SELECT '{workspace_id}', id, '{target_id}' FROM comments"
        ),
    ] {
        assert!(runs(sql.clone()).await, "{sql}");
    }
    let snapshot = async || {
        db::query!(
            "SELECT jsonb_build_array(
                 (SELECT jsonb_agg(jsonb_build_array(id, issue_id, parent_id, body) ORDER BY id) FROM comments),
                 (SELECT jsonb_agg(comment_id ORDER BY comment_id) FROM comment_reactions),
                 (SELECT jsonb_agg(comment_id ORDER BY comment_id) FROM files),
                 (SELECT jsonb_agg(source_comment_id ORDER BY source_comment_id) FROM agent_memories),
                 (SELECT jsonb_agg(source_comment_id ORDER BY source_comment_id) FROM links))"
        )
        .scalar::<db::Json<Value>>()
        .await
        .expect("a query")
        .expect("rows")
        .0
    };
    let before = snapshot().await;

    db::transaction(async |tx| release_comment_migration::migrate(tx).await)
        .await
        .expect("the migration");

    assert_eq!(snapshot().await, before);
}
