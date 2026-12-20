use app::models::{
    Activity, AgentMemory, AgentMemoryKind, App, AppVersion, Connection, Epic, File, Hue, Issue, IssueRelation,
    IssueType, Label, OauthClient, OauthCode, Page, Project, RelationKind, Release, ReleaseApp, ReleaseStage, Runner,
    Status, StatusCategory, User, UserKind, Workspace, WorkspaceMember,
};
use laravel::db::{self, Json};
use laravel::model::create;
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use laravel::time::civil::Date;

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

// A slug outside the pattern never reaches the table.
// GIVEN a migrated database
// WHEN a workspace is inserted with a slug that breaks the pattern
// THEN the insert fails
#[laravel::test]
async fn a_workspace_with_a_bad_slug_is_rejected(_app: Application) {
    for slug in ["Bad Slug", "-lead", "trail-", "ab", "UPPER", "under_score"] {
        assert!(
            create!(Workspace { name: "Acme", slug }).await.is_err(),
            "slug `{slug}` was accepted"
        );
    }

    a_workspace("acme-1").await;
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

// An issue cannot relate to itself.
// GIVEN an issue
// WHEN it is made to block itself
// THEN the insert fails
#[laravel::test]
async fn an_issue_cannot_relate_to_itself(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let project = a_project(&workspace, "PAY").await;
    let status = a_status(&project, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");
    let issue = an_issue(&project, &status, 1, &user).await.expect("an issue");

    let result = create!(IssueRelation {
        issue_id: issue.id,
        related_issue_id: issue.id,
        kind: RelationKind::Blocks
    })
    .await;

    assert!(result.is_err());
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

// Deleting a project removes what it owns.
// GIVEN a project with a status and an issue using it
// WHEN the project is deleted
// THEN the delete works and the status and the issue are gone
#[laravel::test]
async fn deleting_a_project_cascades_its_issues_and_statuses(app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let project = a_project(&workspace, "PAY").await;
    let status = a_status(&project, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");
    an_issue(&project, &status, 1, &user).await.expect("an issue");
    let project_id = project.id;

    db::query!("DELETE FROM projects WHERE id = {project_id}")
        .statement()
        .await
        .expect("the project is deleted");

    app.assert_database_empty("issues").await;
    app.assert_database_empty("statuses").await;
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

// A user is a human or an agent.
// GIVEN a user inserted without a kind
// WHEN a user is inserted with the kind `robot`
// THEN the first is human and the insert fails
#[laravel::test]
async fn a_user_kind_is_human_or_agent(_app: Application) {
    let ada = a_user("ada@example.com").await;

    let result = db::query!(
        "INSERT INTO users (id, name, email, kind, created_at, updated_at) VALUES (gen_random_uuid(), 'Bot', 'bot@example.com', 'robot', now(), now())"
    )
    .statement()
    .await;

    assert_eq!(ada.kind, UserKind::Human);
    assert!(result.is_err());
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

// A client lists at most five redirect URIs, and they round-trip.
// GIVEN an OAuth client saved with one redirect URI
// WHEN it is read back, and a client with six URIs is inserted
// THEN the URI matches and the six-URI insert fails
#[laravel::test]
async fn an_oauth_client_has_at_most_five_redirect_uris(_app: Application) {
    let uri = "https://example.com/callback".to_string();
    an_oauth_client("one", vec![uri.clone()]).await.expect("a client");

    let stored = OauthClient::find("one").await.expect("a query").expect("the client");
    let too_many = an_oauth_client("many", vec![uri.clone(); 6]).await;

    assert_eq!(stored.redirect_uris.0, vec![uri]);
    assert!(too_many.is_err());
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

// Deleting an epic leaves its issues in the project.
// GIVEN an issue in an epic
// WHEN the epic is deleted
// THEN the issue stays with no epic and the same project
#[laravel::test]
async fn deleting_an_epic_clears_epic_id_and_keeps_project_id(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let project = a_project(&workspace, "PAY").await;
    let status = a_status(&project, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");
    let issue = an_issue(&project, &status, 1, &user).await.expect("an issue");
    let epic = an_epic(&project, "Launch", None, None).await.expect("an epic");
    let (issue_id, epic_id) = (issue.id, epic.id);
    db::query!("UPDATE issues SET epic_id = {epic_id} WHERE id = {issue_id}")
        .statement()
        .await
        .expect("the issue joins the epic");

    db::query!("DELETE FROM epics WHERE id = {epic_id}")
        .statement()
        .await
        .expect("the epic is deleted");

    let issue = Issue::find(issue_id).await.expect("a query").expect("the issue stays");
    assert_eq!(issue.epic_id, None);
    assert_eq!(issue.project_id, project.id);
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

async fn a_release(project: &Project, version: &str, stage: ReleaseStage) -> laravel::Result<Release> {
    create!(Release {
        workspace_id: project.workspace_id,
        project_id: project.id,
        version,
        stage
    })
    .await
}

// An app name is taken once per project, in any letter case.
// GIVEN the app "Android" in project PAY
// WHEN "android" is added to PAY, and "Android" to project OPS
// THEN the first insert fails and the second works
#[laravel::test]
async fn app_names_are_unique_per_project(_app: Application) {
    let workspace = a_workspace("acme").await;
    let (pay, ops) = (a_project(&workspace, "PAY").await, a_project(&workspace, "OPS").await);
    an_app(&pay, "Android").await.expect("the first app");

    assert!(an_app(&pay, "android").await.is_err());
    an_app(&ops, "Android").await.expect("the same name elsewhere");
}

// A version is taken once per project among live releases, in any letter case.
// GIVEN the planned release "V1" in project PAY
// WHEN "v1" is added to PAY, then "V1" is canceled and "v1" is added again, then that one is trashed and "V1" is added again
// THEN the first insert fails, and the other two work
// AND a version with spaces around it is refused
#[laravel::test]
async fn release_versions_are_unique_among_live_releases(_app: Application) {
    let workspace = a_workspace("acme").await;
    let pay = a_project(&workspace, "PAY").await;
    let first = a_release(&pay, "V1", ReleaseStage::Planned)
        .await
        .expect("the first release");
    let first_id = first.id;

    assert!(a_release(&pay, "v1", ReleaseStage::Planned).await.is_err());
    assert!(a_release(&pay, " v2 ", ReleaseStage::Planned).await.is_err());

    db::query!("UPDATE releases SET stage = 'canceled' WHERE id = {first_id}")
        .statement()
        .await
        .expect("the release is canceled");
    let second = a_release(&pay, "v1", ReleaseStage::Planned)
        .await
        .expect("the version is free again");
    let second_id = second.id;

    db::query!("UPDATE releases SET deleted_at = now() WHERE id = {second_id}")
        .statement()
        .await
        .expect("the release is trashed");
    a_release(&pay, "V1", ReleaseStage::Planned)
        .await
        .expect("the version is free in the trash");
}

// A release that was released cannot go to the trash.
// GIVEN a released release and a planned release
// WHEN each one is trashed
// THEN the released one is refused and the planned one is trashed
#[laravel::test]
async fn a_released_release_cannot_be_trashed(_app: Application) {
    let workspace = a_workspace("acme").await;
    let pay = a_project(&workspace, "PAY").await;
    let released = a_release(&pay, "1.0", ReleaseStage::Planned).await.expect("a release");
    let planned = a_release(&pay, "2.0", ReleaseStage::Planned).await.expect("a release");
    let (released_id, planned_id) = (released.id, planned.id);
    db::query!("UPDATE releases SET stage = 'released', released_on = current_date WHERE id = {released_id}")
        .statement()
        .await
        .expect("the release is released");

    let refused = db::query!("UPDATE releases SET deleted_at = now() WHERE id = {released_id}")
        .statement()
        .await;
    let trashed = db::query!("UPDATE releases SET deleted_at = now() WHERE id = {planned_id}")
        .statement()
        .await;

    assert!(refused.is_err());
    assert!(trashed.is_ok());
}

// An activity row about a release has no other subject, and goes with the release.
// GIVEN an epic and a release of one workspace
// WHEN activity is recorded with both ids, and with only the release, then the release is deleted
// THEN the first insert fails, the second works and the delete removes the release's activity
#[laravel::test]
async fn activity_can_have_a_release_as_its_only_subject(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let project = a_project(&workspace, "PAY").await;
    let epic = an_epic(&project, "Sync", None, None).await.expect("an epic");
    let release = a_release(&project, "1.0", ReleaseStage::Planned)
        .await
        .expect("a release");

    let both = create!(Activity {
        workspace_id: workspace.id,
        epic_id: epic.id,
        release_id: release.id,
        actor_id: user.id,
        kind: "x"
    })
    .await;
    let release_only = create!(Activity {
        workspace_id: workspace.id,
        release_id: release.id,
        actor_id: user.id,
        kind: "x"
    })
    .await;

    assert!(both.is_err());
    assert!(release_only.is_ok());

    let release_id = release.id;
    db::query!("DELETE FROM releases WHERE id = {release_id}")
        .statement()
        .await
        .expect("the release is deleted");
    let remaining = Activity::query()
        .filter(Activity::release_id.eq(release_id))
        .get()
        .await
        .expect("a query");
    assert!(remaining.is_empty());
}

// An issue joins only a release of its own project, and a deleted release only clears the issue.
// GIVEN a release in each of two projects and an issue in project PAY
// WHEN the issue's release_id is set to the other project's release, then to its own, and its release is deleted
// THEN the first update fails, the second works and the delete leaves the issue with no release
#[laravel::test]
async fn an_issue_cannot_join_a_release_of_another_project(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let (pay, ops) = (a_project(&workspace, "PAY").await, a_project(&workspace, "OPS").await);
    let status = a_status(&pay, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");
    let issue = an_issue(&pay, &status, 1, &user).await.expect("an issue");
    let foreign = a_release(&ops, "1.0", ReleaseStage::Planned).await.expect("a release");
    let own = a_release(&pay, "1.0", ReleaseStage::Planned).await.expect("a release");
    let (issue_id, foreign_id, own_id) = (issue.id, foreign.id, own.id);

    let refused = db::query!("UPDATE issues SET release_id = {foreign_id} WHERE id = {issue_id}")
        .statement()
        .await;
    let accepted = db::query!("UPDATE issues SET release_id = {own_id} WHERE id = {issue_id}")
        .statement()
        .await;
    db::query!("DELETE FROM releases WHERE id = {own_id}")
        .statement()
        .await
        .expect("the release is deleted");

    let issue = Issue::find(issue_id).await.expect("a query").expect("the issue stays");
    assert!(refused.is_err());
    assert!(accepted.is_ok());
    assert_eq!(issue.release_id, None);
}

// A release covers only apps of its own project.
// GIVEN a release and an app in project PAY, and an app in project OPS
// WHEN each app is added to the release
// THEN the OPS app is refused and the PAY app works
#[laravel::test]
async fn a_release_cannot_cover_an_app_of_another_project(_app: Application) {
    let workspace = a_workspace("acme").await;
    let (pay, ops) = (a_project(&workspace, "PAY").await, a_project(&workspace, "OPS").await);
    let release = a_release(&pay, "1.0", ReleaseStage::Planned).await.expect("a release");
    let own = an_app(&pay, "Android").await.expect("an app");
    let foreign = an_app(&ops, "Android").await.expect("an app");

    let add = |app: &App| {
        create!(ReleaseApp {
            release_id: release.id,
            project_id: pay.id,
            app_id: app.id,
            version: "1.0"
        })
    };

    assert!(add(&foreign).await.is_err());
    assert!(add(&own).await.is_ok());
}

// A version row belongs to an app of its own project.
// GIVEN an app in project PAY and an app in project OPS
// WHEN a version is recorded for each app under project PAY
// THEN the OPS app is refused and the PAY app works
#[laravel::test]
async fn an_app_version_cannot_point_at_an_app_of_another_project(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let (pay, ops) = (a_project(&workspace, "PAY").await, a_project(&workspace, "OPS").await);
    let own = an_app(&pay, "Android").await.expect("an app");
    let foreign = an_app(&ops, "Android").await.expect("an app");
    let released_on = "2026-12-20".parse::<Date>().expect("a date");

    let record = async |app: &App| {
        db::transaction(async |tx| {
            AppVersion::record(tx, pay.id, app.id, "1.0", released_on, None, user.id, None).await
        })
        .await
    };

    assert!(record(&foreign).await.is_err());
    assert!(record(&own).await.is_ok());
}
