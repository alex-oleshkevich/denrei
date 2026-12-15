#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

use app::actions::epics::{
    EpicChange, EpicState, EpicTrash, IssueCounts, NewEpic, create_epic, epic_changes, epic_state, epic_write_changes,
    project_epics, set_epic_deleted_at, update_epic,
};
use app::models::{Hue, Issue, IssueType, Project, Status, StatusCategory, User, UserKind, Workspace};
use app::sync::Change;
use laravel::db;
use laravel::model::create;
use laravel::str::{Uuid, uuid};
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
const EPICS_PER_PROJECT: usize = 200;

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

fn counts(total: i64, open: i64, started: i64, completed: i64) -> IssueCounts {
    IssueCounts {
        total,
        open,
        started,
        completed,
    }
}

fn assert_invalid_on(error: &laravel::Error, field: &str) {
    let invalid = error.downcast_ref::<InvalidInput>().expect("an invalid input");
    assert!(
        format!("{invalid:?}").contains(field),
        "{invalid:?} does not name {field}"
    );
}

// GIVEN counts of an epic's live issues by category
// WHEN the state is worked out
// THEN no issues, only open unstarted issues, or a canceled issue beside an open one read Planned
// AND a started issue, or a completed issue beside an open one, read In progress
// AND issues none of which is open, canceled ones included, read Done
#[test]
fn the_state_follows_the_issue_counts() {
    let cases = [
        (counts(0, 0, 0, 0), EpicState::Planned),
        (counts(2, 2, 0, 0), EpicState::Planned),
        (counts(2, 2, 1, 0), EpicState::InProgress),
        (counts(2, 1, 0, 1), EpicState::InProgress),
        (counts(2, 0, 0, 2), EpicState::Done),
        (counts(2, 0, 0, 1), EpicState::Done),
        (counts(2, 0, 0, 0), EpicState::Done),
        (counts(2, 1, 0, 0), EpicState::Planned),
    ];

    for (counts, expected) in cases {
        assert_eq!(epic_state(&counts), expected, "{:?}", counts.total);
    }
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

// GIVEN an epic with 3 Done, 1 In Progress, 4 Todo and 2 Canceled issues
// WHEN project_epics reads it
// THEN counted_issues is 8 and completed_issues is 3
#[laravel::test]
async fn counted_issues_leave_out_canceled_ones(_app: Application) {
    use StatusCategory::{Canceled, Completed, Started, Unstarted};
    let mut board = Board::new().await;
    let categories = [[Completed; 3].as_slice(), &[Started], &[Unstarted; 4], &[Canceled; 2]].concat();
    board.epic("Launch", None, &categories).await;

    let epics = board.epics().await;

    assert_eq!(epics[0]["counted_issues"], 8);
    assert_eq!(epics[0]["completed_issues"], 3);
    assert_eq!(epics[0]["hue"], "green");
}

// GIVEN epics with a late date, an early date, no date, and two on the same date
// WHEN project_epics reads them
// THEN they come ordered by target date, then title, with the undated one last
#[laravel::test]
async fn project_epics_orders_by_target_date_then_title(_app: Application) {
    let mut board = Board::new().await;
    for (title, target) in [
        ("Zeta", Some("2026-03-01")),
        ("Undated", None),
        ("Beta", Some("2026-02-01")),
        ("Alpha", Some("2026-02-01")),
    ] {
        board.epic(title, target, &[]).await;
    }

    let titles: Vec<Value> = board.epics().await.iter().map(|epic| epic["title"].clone()).collect();

    assert_eq!(titles, ["Alpha", "Beta", "Zeta", "Undated"]);
}

// GIVEN 201 epics in one project and one in another
// WHEN project_epics reads the first project
// THEN it returns the first 200 in order, none of the other project's
#[laravel::test]
async fn project_epics_returns_at_most_200_of_one_project(_app: Application) {
    let board = Board::new().await;
    let (workspace_id, project_id) = (board.workspace.id, board.project.id);
    let other = create!(Project {
        workspace_id: board.workspace.id,
        key: "OPS",
        name: "Operations",
        hue: Hue::Red
    })
    .await
    .expect("a project");
    let other_id = other.id;
    for id in [project_id, other_id] {
        let count = if id == project_id { EPICS_PER_PROJECT + 1 } else { 1 };
        let count = i32::try_from(count).expect("a small count");
        db::query!(
            "INSERT INTO epics (id, workspace_id, project_id, title, hue, created_at, updated_at) \
             SELECT gen_random_uuid(), {workspace_id}, {id}, 'Epic ' || lpad(n::text, 3, '0'), 'green', now(), now() \
             FROM generate_series(1, {count}) AS n"
        )
        .statement()
        .await
        .expect("epics");
    }

    let epics = board.epics().await;

    assert_eq!(epics.len(), EPICS_PER_PROJECT);
    assert_eq!(epics[0]["title"], "Epic 001");
    assert_eq!(epics[EPICS_PER_PROJECT - 1]["title"], "Epic 200");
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

// GIVEN an epic with two issues
// WHEN it is deleted through another project's id, then through its own
// THEN the first is a 404 and the epic stays, the second removes it and the issues stay with no epic
// AND epic_changes names each distinct epic once
#[laravel::test]
async fn deleting_an_epic_keeps_its_issues(app: Application) {
    use StatusCategory::Unstarted;
    let mut board = Board::new().await;
    let epic_id = board.epic("Launch", None, &[Unstarted, Unstarted]).await;
    let (workspace_id, project_id) = (board.workspace.id, board.project.id);

    let trashed_at = Some(laravel::now().into());
    let member_id = board.member.id;

    assert!(
        set_epic_deleted_at(workspace_id, member_id, uuid(), epic_id, trashed_at)
            .await
            .is_err()
    );
    assert_eq!(board.epics().await.len(), 1);
    set_epic_deleted_at(workspace_id, member_id, project_id, epic_id, trashed_at)
        .await
        .expect("a delete");

    app.assert_database_count("epics", 1).await;
    assert!(board.epics().await.is_empty());
    app.assert_database_count("issues", 2).await;
    let kept = Issue::query()
        .filter(Issue::project_id.eq(project_id) & Issue::epic_id.eq(epic_id))
        .count()
        .await
        .expect("a count");
    assert_eq!(kept, 2);
    assert_eq!(epic_changes(Some(epic_id), Some(epic_id)).len(), 1);
    assert_eq!(epic_changes(Some(epic_id), None).len(), 1);
    assert_eq!(epic_changes(Some(epic_id), Some(uuid())).len(), 2);
    assert!(epic_changes(None, None).is_empty());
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

// GIVEN an epic of project API and a member of project PAY
// WHEN an issue of PAY is put in API's epic, or in a random epic id
// THEN each is a 422 on epic_id, "This epic does not belong to the project."
// AND leaving the epic needs no check
#[laravel::test]
async fn an_epic_of_another_project_is_refused(_app: Application) {
    let board = Board::new().await;
    let foreign_project = create!(Project {
        workspace_id: board.workspace.id,
        key: "API",
        name: "Api",
        hue: Hue::Blue
    })
    .await
    .expect("a project");
    let foreign = create_epic(
        board.workspace.id,
        board.member.id,
        foreign_project.id,
        new_epic("Foreign", None),
    )
    .await
    .expect("an epic");
    let foreign_id: Uuid = value(&foreign)["epic_id"]
        .as_str()
        .expect("an id")
        .parse()
        .expect("a uuid");

    for epic_id in [foreign_id, uuid()] {
        let error = epic_write_changes(board.project.id, None, Some(epic_id), false)
            .await
            .err()
            .expect("an epic outside the project");
        assert_invalid_on(&error, "epic_id");
        assert!(format!("{error:?}").contains("This epic does not belong to the project."));
    }
    assert_eq!(changed_epics(&board, Some(foreign_id), None, false).await, [foreign_id]);
}
