use app::models::{
    Activity, AgentMemory, AgentMemoryKind, Connection, Epic, File, Hue, Issue, IssueRelation, IssueType, Label,
    OauthClient, OauthCode, Page, Project, RelationKind, Runner, Status, StatusCategory, User, UserKind, Workspace,
    WorkspaceMember,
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

// AC 17
// GIVEN an issue
// WHEN a criterion is inserted with the status "done", an empty text, or the position -1
// THEN each insert fails
#[laravel::test]
async fn a_criterion_needs_a_valid_status_text_and_position(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let project = a_project(&workspace, "PAY").await;
    let status = a_status(&project, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");
    let issue = an_issue(&project, &status, 1, &user).await.expect("an issue");

    let (workspace_id, issue_id) = (workspace.id, issue.id);
    for (text, position, status) in [("A", 0, "done"), ("", 0, "open"), ("A", -1, "open")] {
        let result = db::query!(
            "INSERT INTO acceptance_criteria (id, workspace_id, issue_id, position, text, status, created_at, updated_at) VALUES (gen_random_uuid(), {workspace_id}, {issue_id}, {position}, {text}, {status}, now(), now())"
        )
        .statement()
        .await;

        assert!(result.is_err());
    }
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

async fn a_connection(workspace: &Workspace, user: &User, client_id: Option<&str>) -> laravel::Result<Connection> {
    create!(Connection {
        workspace_id: workspace.id,
        user_id: user.id,
        client_id,
        scope: "write",
        secret_hash: vec![1, 2, 3]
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

// Removing a client removes what it granted.
// GIVEN an OAuth client with a connection
// WHEN the client is deleted
// THEN the connection is gone
#[laravel::test]
async fn deleting_an_oauth_client_cascades_its_connections(app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    an_oauth_client("cli", vec![]).await.expect("a client");
    a_connection(&workspace, &user, Some("cli"))
        .await
        .expect("a connection");

    db::query!("DELETE FROM oauth_clients WHERE id = 'cli'")
        .statement()
        .await
        .expect("the client is deleted");

    app.assert_database_empty("connections").await;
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

// A runner has a name of 1 to 64 characters and belongs to one member.
// GIVEN an agent member
// WHEN a runner is inserted with an empty name, a 65-character name, or a user who is no member
// THEN each insert fails, and a valid runner is saved with empty labels
#[laravel::test]
async fn a_runner_needs_a_valid_name_and_a_membership(_app: Application) {
    let workspace = a_workspace("acme").await;
    let agent = an_agent_member(&workspace, "bot@example.com").await;
    let stranger = a_user("ada@example.com").await;

    assert!(a_runner(&workspace, &agent, "", "online").await.is_err());
    assert!(a_runner(&workspace, &agent, &"a".repeat(65), "online").await.is_err());
    assert!(a_runner(&workspace, &stranger, "laptop", "online").await.is_err());
    let runner = a_runner(&workspace, &agent, "laptop", "online")
        .await
        .expect("a runner");

    assert_eq!(runner.labels, serde_json::json!({}));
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

// Labels and agent info are JSON objects.
// GIVEN an agent member and a runner
// WHEN labels or agent_info are set to a JSON array
// THEN the update fails
#[laravel::test]
async fn runner_labels_and_agent_info_are_objects(_app: Application) {
    let workspace = a_workspace("acme").await;
    let agent = an_agent_member(&workspace, "bot@example.com").await;
    let runner = a_runner(&workspace, &agent, "laptop", "online")
        .await
        .expect("a runner");
    let runner_id = runner.id;

    let labels = db::query!("UPDATE runners SET labels = '[]'::jsonb WHERE id = {runner_id}")
        .statement()
        .await;
    let info = db::query!("UPDATE runners SET agent_info = '[]'::jsonb WHERE id = {runner_id}")
        .statement()
        .await;

    assert!(labels.is_err());
    assert!(info.is_err());
}

// A runner name is unique per agent.
// GIVEN a runner named laptop for an agent
// WHEN the same agent gets a second runner named laptop
// THEN the insert fails, while another agent may use the name
#[laravel::test]
async fn a_runner_name_is_unique_per_agent(_app: Application) {
    let workspace = a_workspace("acme").await;
    let agent = an_agent_member(&workspace, "bot@example.com").await;
    let other = an_agent_member(&workspace, "bot2@example.com").await;
    a_runner(&workspace, &agent, "laptop", "online")
        .await
        .expect("a runner");

    assert!(a_runner(&workspace, &agent, "laptop", "online").await.is_err());
    assert!(a_runner(&workspace, &other, "laptop", "online").await.is_ok());
}

// A runner goes with its membership.
// GIVEN a runner
// WHEN its membership row is deleted
// THEN the runner is gone
#[laravel::test]
async fn deleting_a_membership_cascades_its_runners(app: Application) {
    let workspace = a_workspace("acme").await;
    let agent = an_agent_member(&workspace, "bot@example.com").await;
    a_runner(&workspace, &agent, "laptop", "online")
        .await
        .expect("a runner");
    let (workspace_id, user_id) = (workspace.id, agent.id);

    db::query!("DELETE FROM workspace_members WHERE workspace_id = {workspace_id} AND user_id = {user_id}")
        .statement()
        .await
        .expect("the membership is deleted");

    app.assert_database_empty("runners").await;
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

// An epic has a title of 1 to 255 characters and a start date no later than its target date.
// GIVEN a project
// WHEN epics are inserted with an empty title, a 256-character title, and a target before the start
// THEN each insert fails, while a 255-character title, equal dates and one date alone are saved
#[laravel::test]
async fn an_epic_needs_a_title_and_ordered_dates(_app: Application) {
    let workspace = a_workspace("acme").await;
    let project = a_project(&workspace, "PAY").await;

    assert!(an_epic(&project, "", None, None).await.is_err());
    assert!(an_epic(&project, &"a".repeat(256), None, None).await.is_err());
    assert!(
        an_epic(&project, "Launch", Some("2026-02-01"), Some("2026-01-31"))
            .await
            .is_err()
    );
    assert!(an_epic(&project, &"a".repeat(255), None, None).await.is_ok());
    assert!(
        an_epic(&project, "Launch", Some("2026-02-01"), Some("2026-02-01"))
            .await
            .is_ok()
    );
    assert!(an_epic(&project, "Launch", Some("2026-02-01"), None).await.is_ok());
    assert!(an_epic(&project, "Launch", None, Some("2026-02-01")).await.is_ok());
}

// An epic color is one of the nine hues.
// GIVEN a project
// WHEN an epic is inserted with the hue `cyan`
// THEN the insert fails
#[laravel::test]
async fn an_epic_hue_is_one_of_the_nine(_app: Application) {
    let workspace = a_workspace("acme").await;
    let project = a_project(&workspace, "PAY").await;
    let (workspace_id, project_id) = (workspace.id, project.id);

    let result = db::query!(
        "INSERT INTO epics (id, workspace_id, project_id, title, hue, created_at, updated_at) \
         VALUES (gen_random_uuid(), {workspace_id}, {project_id}, 'Launch', 'cyan', now(), now())"
    )
    .statement()
    .await;

    assert!(result.is_err());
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

// Deleting a project removes its epics.
// GIVEN a project with an epic
// WHEN the project is deleted
// THEN the delete works and the epic is gone
#[laravel::test]
async fn deleting_a_project_cascades_its_epics(app: Application) {
    let workspace = a_workspace("acme").await;
    let project = a_project(&workspace, "PAY").await;
    an_epic(&project, "Launch", None, None).await.expect("an epic");
    let project_id = project.id;

    db::query!("DELETE FROM projects WHERE id = {project_id}")
        .statement()
        .await
        .expect("the project is deleted");

    app.assert_database_empty("epics").await;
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

// A memory has 1 to 2000 characters and a replacement from its own project.
// GIVEN two projects, a memory in one and an epic
// WHEN memories are inserted with an empty text and a 2001-character text, and the memory is marked replaced by a memory of the other project
// THEN each fails, while a 2000-character text and a replacement from its own project are saved
#[laravel::test]
async fn a_memory_needs_text_and_a_replacement_from_its_own_project(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let project = a_project(&workspace, "PAY").await;
    let other = a_project(&workspace, "OPS").await;

    assert!(a_memory(&project, &user, "", None).await.is_err());
    assert!(a_memory(&project, &user, &"a".repeat(2001), None).await.is_err());
    let old = a_memory(&project, &user, &"a".repeat(2000), None)
        .await
        .expect("a memory");
    let own = a_memory(&project, &user, "New", None).await.expect("a memory");
    let foreign = a_memory(&other, &user, "Foreign", None).await.expect("a memory");
    let (old_id, own_id, foreign_id) = (old.id, own.id, foreign.id);

    let across = db::query!("UPDATE agent_memories SET superseded_by = {foreign_id} WHERE id = {old_id}")
        .statement()
        .await;
    let within = db::query!("UPDATE agent_memories SET superseded_by = {own_id} WHERE id = {old_id}")
        .statement()
        .await;

    assert!(across.is_err());
    assert!(within.is_ok());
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

// Renaming the table renames its constraints and indexes.
// GIVEN the agent_memories table renamed from facts
// WHEN its relations and constraints are listed
// THEN none keeps the old facts name
#[laravel::test]
async fn agent_memories_keeps_no_facts_names(_app: Application) {
    let relations = db::query!("SELECT count(*) FROM pg_class WHERE relname LIKE 'facts%'")
        .scalar::<i64>()
        .await
        .expect("a count");
    let constraints = db::query!("SELECT count(*) FROM pg_constraint WHERE conname LIKE 'facts%'")
        .scalar::<i64>()
        .await
        .expect("a count");

    assert_eq!((relations, constraints), (Some(0), Some(0)));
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

// A page has a title of 1 to 255 characters and a body of at most 100 000.
// GIVEN a workspace
// WHEN pages are inserted with an empty title, a 256-character title and a 100 001-character body
// THEN each insert fails, while a 255-character title and a 100 000-character body are saved
#[laravel::test]
async fn a_page_needs_a_title_and_a_bounded_body(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);

    assert!(a_page(&workspace, None, &user, "", "").await.is_err());
    assert!(a_page(&workspace, None, &user, &"a".repeat(256), "").await.is_err());
    assert!(
        a_page(&workspace, None, &user, "Notes", &"a".repeat(100_001))
            .await
            .is_err()
    );
    assert!(a_page(&workspace, None, &user, &"a".repeat(255), "").await.is_ok());
    assert!(
        a_page(&workspace, None, &user, "Notes", &"a".repeat(100_000))
            .await
            .is_ok()
    );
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

// Links go when either end goes.
// GIVEN a link from an issue to a page and a link from the page to the issue
// WHEN the page is deleted, then the issue
// THEN each deletion takes its links with it
#[laravel::test]
async fn deleting_either_end_of_a_link_drops_it(app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    let project = a_project(&workspace, "PAY").await;
    let status = a_status(&project, "Todo", StatusCategory::Unstarted)
        .await
        .expect("a status");
    let issue = an_issue(&project, &status, 1, &user).await.expect("an issue");
    let page = a_page(&workspace, None, &user, "Notes", "").await.expect("a page");
    let (page_id, issue_id) = (page.id, issue.id);
    a_link(workspace.id, (None, Some(issue_id)), (Some(page_id), None))
        .await
        .expect("a link");

    db::query!("DELETE FROM pages WHERE id = {page_id}")
        .statement()
        .await
        .expect("the page is deleted");

    app.assert_database_empty("links").await;
    let other_page = a_page(&workspace, None, &user, "More", "").await.expect("a page");
    a_link(workspace.id, (Some(other_page.id), None), (None, Some(issue_id)))
        .await
        .expect("a link");

    db::query!("DELETE FROM issues WHERE id = {issue_id}")
        .statement()
        .await
        .expect("the issue is deleted");

    app.assert_database_empty("links").await;
}

// Trashed rows are found by their deletion time.
// GIVEN the epics, comments, epic comments and labels tables
// WHEN the schema is read
// THEN each has a nullable deleted_at column
// AND each of them and the issues table has an index on deleted_at
#[laravel::test]
async fn trashable_tables_have_an_indexed_deleted_at(_app: Application) {
    let columns = db::query!(
        "SELECT table_name FROM information_schema.columns \
         WHERE column_name = 'deleted_at' AND is_nullable = 'YES' \
           AND table_name IN ('epics', 'comments', 'epic_comments', 'labels') ORDER BY table_name"
    )
    .select_as::<String>()
    .await
    .expect("columns");
    let indexes = db::query!(
        "SELECT tablename FROM pg_indexes \
         WHERE indexdef LIKE '%(deleted_at)' \
           AND tablename IN ('issues', 'epics', 'comments', 'epic_comments', 'labels') ORDER BY tablename"
    )
    .select_as::<String>()
    .await
    .expect("indexes");

    assert_eq!(columns, ["comments", "epic_comments", "epics", "labels"]);
    assert_eq!(indexes, ["comments", "epic_comments", "epics", "issues", "labels"]);
}

// Issue search by title uses a trigram index over live rows.
// GIVEN a fresh database after all migrations
// WHEN the extensions and the issue indexes are read
// THEN pg_trgm is installed
// AND issues_title_trgm_index is a GIN index on the title that covers only rows without deleted_at
#[laravel::test]
async fn issue_titles_have_a_trigram_index_for_live_rows(_app: Application) {
    let extensions = db::query!("SELECT extname FROM pg_extension WHERE extname = 'pg_trgm'")
        .select_as::<String>()
        .await
        .expect("extensions");
    let definitions = db::query!("SELECT indexdef FROM pg_indexes WHERE indexname = 'issues_title_trgm_index'")
        .select_as::<String>()
        .await
        .expect("indexes");

    assert_eq!(extensions, ["pg_trgm"]);
    assert_eq!(definitions.len(), 1);
    assert!(
        definitions[0].ends_with("USING gin (title gin_trgm_ops) WHERE (deleted_at IS NULL)"),
        "{}",
        definitions[0]
    );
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
