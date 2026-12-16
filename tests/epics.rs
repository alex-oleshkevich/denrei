#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

use app::actions::epics::{
    EpicChange, EpicTrash, NewEpic, create_epic, epic_write_changes, project_epics, update_epic,
};
use app::models::{Hue, Issue, IssueType, Project, Status, StatusCategory, User, UserKind, Workspace};
use app::sync::Change;
use laravel::db;
use laravel::model::create;
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use laravel::time::civil::Date;
use laravel::validation::{InvalidInput, Sometimes};
use roster::{a_user, a_workspace, join, join_disabled};
use serde_json::{Value, json};

const CATEGORIES: [StatusCategory; 6] = [
    StatusCategory::Backlog,
    StatusCategory::Unstarted,
    StatusCategory::Started,
    StatusCategory::Completed,
    StatusCategory::Canceled,
    StatusCategory::Duplicate,
];

struct Board {
    workspace: Workspace,
    project: Project,
    member: User,
    statuses: Vec<Status>,
    next_number: i32,
}

impl Board {
    async fn new() -> Self {
        let owner = a_user("owner@example.com").await;
        let workspace = a_workspace(&owner, "acme").await;
        let member = a_user("member@example.com").await;
        join(&workspace, &member, "member").await;
        let project = create!(Project {
            workspace_id: workspace.id,
            key: "PAY",
            name: "Payments",
            hue: Hue::Blue
        })
        .await
        .expect("a project");
        let mut statuses = Vec::new();
        for category in CATEGORIES {
            statuses.push(
                create!(Status {
                    project_id: project.id,
                    name: format!("{category:?}"),
                    category,
                    sort_order: 1.0
                })
                .await
                .expect("a status"),
            );
        }

        Self {
            workspace,
            project,
            member,
            statuses,
            next_number: 1,
        }
    }

    fn status(&self, category: StatusCategory) -> &Status {
        self.statuses
            .iter()
            .find(|status| status.category == category)
            .expect("a status of every category")
    }

    async fn epic(&mut self, title: &str, target: Option<&str>, categories: &[StatusCategory]) -> Uuid {
        let epic = create_epic(
            self.workspace.id,
            self.member.id,
            self.project.id,
            new_epic(title, target),
        )
        .await
        .expect("an epic");
        let epic_id = value(&epic)["epic_id"]
            .as_str()
            .expect("an id")
            .parse()
            .expect("a uuid");
        for category in categories {
            self.issue(epic_id, *category).await;
        }

        epic_id
    }

    async fn issue(&mut self, epic_id: Uuid, category: StatusCategory) -> Uuid {
        let issue = create!(Issue {
            workspace_id: self.workspace.id,
            project_id: self.project.id,
            number: self.next_number,
            r#type: IssueType::Task,
            title: "Fix it",
            status_id: self.status(category).id,
            reporter_id: self.member.id,
            epic_id: epic_id
        })
        .await
        .expect("an issue");
        self.next_number += 1;

        issue.id
    }

    async fn epics(&self) -> Vec<Value> {
        project_epics(self.workspace.id, self.project.id, EpicTrash::Live)
            .await
            .expect("epics")
            .iter()
            .map(value)
            .collect()
    }
}

fn value(view: &impl serde::Serialize) -> Value {
    serde_json::to_value(view).expect("a view")
}

fn date(text: &str) -> Date {
    text.parse().expect("a date")
}

fn new_epic(title: &str, target: Option<&str>) -> NewEpic {
    NewEpic {
        title: title.to_string(),
        description: None,
        lead_id: None,
        start_date: None,
        target_date: target.map(date),
        hue: Hue::Green,
    }
}

fn no_change() -> EpicChange {
    EpicChange {
        title: Sometimes::Missing,
        description: Sometimes::Missing,
        lead_id: Sometimes::Missing,
        start_date: Sometimes::Missing,
        target_date: Sometimes::Missing,
        hue: Sometimes::Missing,
    }
}

fn assert_invalid_on(error: &laravel::Error, field: &str) {
    let invalid = error.downcast_ref::<InvalidInput>().expect("an invalid input");
    assert!(
        format!("{invalid:?}").contains(field),
        "{invalid:?} does not name {field}"
    );
}

// GIVEN epics built with each combination of issue statuses
// WHEN project_epics reads them
// THEN each reads the state of the AC-4 rule, with live issues only
// AND an epic of only Canceled and Duplicate issues reads Done with counted 0
#[laravel::test]
async fn project_epics_reads_the_state_from_the_issues(_app: Application) {
    use StatusCategory::{Backlog, Canceled, Completed, Duplicate, Started, Unstarted};
    let mut board = Board::new().await;
    let cases: [(&str, &[StatusCategory], &str); 8] = [
        ("empty", &[], "planned"),
        ("not started", &[Backlog, Unstarted], "planned"),
        ("started", &[Started, Unstarted], "in_progress"),
        ("one done", &[Completed, Unstarted], "in_progress"),
        ("all done", &[Completed, Completed], "done"),
        ("done and canceled", &[Completed, Canceled], "done"),
        ("only dropped", &[Canceled, Duplicate], "done"),
        ("todo and canceled", &[Unstarted, Canceled], "planned"),
    ];
    for (title, categories, _) in cases {
        board.epic(title, None, categories).await;
    }
    let deleted = board.epic("done deleted", None, &[Unstarted]).await;
    let done = board.issue(deleted, Completed).await;
    db::query!("UPDATE issues SET deleted_at = now() WHERE id = {done}")
        .statement()
        .await
        .expect("a soft delete");

    let epics = board.epics().await;

    let state_of = |title: &str| {
        let epic = epics.iter().find(|epic| epic["title"] == title).expect("an epic");
        (epic["state"].clone(), epic["counted_issues"].clone())
    };
    for (title, _, expected) in cases {
        assert_eq!(state_of(title).0, expected, "{title}");
    }
    assert_eq!(state_of("only dropped"), (json!("done"), json!(0)));
    assert_eq!(state_of("done deleted"), (json!("planned"), json!(1)));
}

// GIVEN an agent, a removed member, a user of another workspace and a member
// WHEN an epic is created or updated with each of them as lead
// THEN the first three are 422 on lead_id and no row or change is recorded
// AND the member is accepted
#[laravel::test]
async fn the_lead_is_an_active_person_of_the_workspace(app: Application) {
    let mut board = Board::new().await;
    let agent = create!(User {
        name: "Bot",
        email: "bot@example.com",
        kind: UserKind::Agent
    })
    .await
    .expect("an agent");
    join(&board.workspace, &agent, "member").await;
    let removed = a_user("removed@example.com").await;
    join_disabled(&board.workspace, &removed).await;
    let stranger = a_user("stranger@example.com").await;
    let existing = board.epic("Launch", None, &[]).await;
    let (workspace_id, project_id) = (board.workspace.id, board.project.id);

    for lead in [&agent, &removed, &stranger] {
        let input = NewEpic {
            lead_id: Some(lead.id),
            ..new_epic("Other", None)
        };
        let error = create_epic(workspace_id, board.member.id, project_id, input)
            .await
            .err()
            .expect("a bad lead");
        assert_invalid_on(&error, "lead_id");

        let change = EpicChange {
            lead_id: Sometimes::Present(Some(lead.id)),
            ..no_change()
        };
        let error = update_epic(workspace_id, board.member.id, project_id, existing, change)
            .await
            .err()
            .expect("a bad lead");
        assert_invalid_on(&error, "lead_id");
    }

    app.assert_database_count("epics", 1).await;
    let input = NewEpic {
        lead_id: Some(board.member.id),
        ..new_epic("Other", None)
    };
    create_epic(workspace_id, board.member.id, project_id, input)
        .await
        .expect("a member lead");
    app.assert_database_count("epics", 2).await;
}

// GIVEN an epic starting 2026-02-01
// WHEN an epic is created with a target before its start, and the epic's target is changed to before its start
// THEN both are 422 on target_date and nothing is stored or changed
// AND equal dates are accepted
#[laravel::test]
async fn the_target_date_may_not_precede_the_start_date(app: Application) {
    let board = Board::new().await;
    let (workspace_id, project_id) = (board.workspace.id, board.project.id);
    let dated = |start: &str, target: &str| NewEpic {
        start_date: Some(date(start)),
        ..new_epic("Launch", Some(target))
    };
    let epic = create_epic(
        workspace_id,
        board.member.id,
        project_id,
        dated("2026-02-01", "2026-02-01"),
    )
    .await
    .expect("equal dates");
    let epic_id = value(&epic)["epic_id"]
        .as_str()
        .expect("an id")
        .parse()
        .expect("a uuid");

    let error = create_epic(
        workspace_id,
        board.member.id,
        project_id,
        dated("2026-02-01", "2026-01-31"),
    )
    .await
    .err()
    .expect("a target before the start");
    assert_invalid_on(&error, "target_date");
    let change = EpicChange {
        target_date: Sometimes::Present(Some(date("2026-01-31"))),
        ..no_change()
    };
    let error = update_epic(workspace_id, board.member.id, project_id, epic_id, change)
        .await
        .err()
        .expect("a target before the start");
    assert_invalid_on(&error, "target_date");

    app.assert_database_count("epics", 1).await;
    assert_eq!(board.epics().await[0]["target_date"], "2026-02-01");
}

async fn changed_epics(board: &Board, before: Option<Uuid>, after: Option<Uuid>, is_status_changed: bool) -> Vec<Uuid> {
    let changes = epic_write_changes(board.project.id, before, after, is_status_changed)
        .await
        .expect("changes");

    changes.iter().map(updated_epic).collect()
}

fn updated_epic(change: &Change) -> Uuid {
    assert_eq!(value(change)["model"], "epics");
    assert_eq!(value(change)["action"], "U");

    change.id
}

// GIVEN epics E and F of one project
// WHEN an issue write changes its status in E, joins E, leaves E, or moves from E to F
// THEN each records an epics Update for exactly the epics it touches, old first, then new
// AND a status change with no epic, or a write that changes neither, records none
#[laravel::test]
async fn an_issue_write_names_the_epics_it_touches(_app: Application) {
    let mut board = Board::new().await;
    let epic = board.epic("Launch", None, &[]).await;
    let other = board.epic("Later", None, &[]).await;

    assert_eq!(changed_epics(&board, Some(epic), Some(epic), true).await, [epic]);
    assert_eq!(changed_epics(&board, None, Some(epic), false).await, [epic]);
    assert_eq!(changed_epics(&board, Some(epic), None, false).await, [epic]);
    assert_eq!(
        changed_epics(&board, Some(epic), Some(other), false).await,
        [epic, other]
    );
    assert_eq!(
        changed_epics(&board, Some(epic), Some(other), true).await,
        [epic, other]
    );
    assert!(changed_epics(&board, None, None, true).await.is_empty());
    assert!(changed_epics(&board, Some(epic), Some(epic), false).await.is_empty());
}
