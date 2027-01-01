use std::collections::HashSet;

use laravel::db::{self, Json};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::time::civil::Date;
use laravel::validation::{Sometimes, Validate, invalid};
use serde::Serialize;
use serde_json::{Value, json};

use crate::actions::agents::find_active_agent;
use crate::actions::epics::{EpicSummary, joined_ids, live_epics};
use crate::actions::loops::{LoopChange, LoopView, create_loop, loop_view, update_loop};
use crate::actions::members::lock_workspace;
use crate::models::{Loop, Overview, OverviewBlock, Project, PullRequestState, User, Workspace};
use crate::rules::is_hidden;
use crate::runner::{RunnerKey, RunnerRegistry};
use crate::sync::{Action, Change, record_change};

const MAX_BLOCKS: usize = 30;
// Postgres counts its jsonb text, which spaces out ':' and ',', so this stays under the column's 65,536.
const MAX_BLOCKS_BYTES: usize = 60_000;
const MAX_TITLE_CHARS: usize = 90;
const MAX_HEADING_CHARS: usize = 40;
const MAX_LIST_ITEMS: usize = 7;
const MAX_ITEM_CHARS: usize = 80;
const MAX_IDS: usize = 50;
const MAX_WAITING: usize = 50;
const DIGEST_LIMIT: i64 = 50;
const DIGEST_DAYS: i64 = 7;

#[laravel::input]
#[validate(authenticated)]
pub struct OverviewWriter {
    pub agent_id: Option<Uuid>,
    pub recurrence: String,
    pub starts_on: Date,
    pub instructions: String,
}

#[derive(Serialize)]
pub struct OverviewView {
    title: Option<String>,
    blocks: Vec<OverviewBlock>,
    written_at: Option<Timestamp>,
    #[serde(rename = "loop")]
    loop_: Option<LoopView>,
    is_workspace_writer: bool,
    is_agent_offline: bool,
    waiting: Vec<Waiting>,
    epics: Vec<EpicSummary>,
    pull_requests: Vec<OverviewPullRequest>,
    releases: Vec<OverviewRelease>,
    projects: Vec<OverviewProject>,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum Waiting {
    Review(Review),
    Answer(Answer),
}

impl Waiting {
    fn since(&self) -> Timestamp {
        match self {
            Self::Review(review) => review.since,
            Self::Answer(answer) => answer.since,
        }
    }
}

#[derive(db::FromRow, Serialize)]
struct Review {
    issue_key: String,
    title: String,
    project_key: String,
    since: Timestamp,
    pull_requests: Json<Vec<Value>>,
}

#[derive(db::FromRow, Serialize)]
struct Answer {
    session_id: Uuid,
    question: String,
    agent_name: String,
    project_key: Option<String>,
    since: Timestamp,
}

#[derive(db::FromRow, Serialize)]
struct OverviewPullRequest {
    pull_request_id: Uuid,
    project_key: String,
    #[serde(skip)]
    issue_key: String,
    title: String,
    number: i32,
    url: String,
    state: PullRequestState,
    updated_at: Timestamp,
}

#[derive(db::FromRow, Serialize)]
struct OverviewRelease {
    release_id: Uuid,
    project_key: String,
    name: String,
    target_date: Option<Date>,
    released_on: Option<Date>,
}

#[derive(db::FromRow, Serialize)]
struct OverviewProject {
    key: String,
    name: String,
    title: String,
}

#[derive(db::FromRow, Serialize)]
struct FinishedIssue {
    key: String,
    title: String,
    epic_title: Option<String>,
    done_at: Timestamp,
}

#[derive(db::FromRow, Serialize)]
struct OpenIssue {
    key: String,
    title: String,
    epic_title: Option<String>,
}

#[derive(db::FromRow, Serialize)]
struct CoveredProject {
    key: String,
    name: String,
}

/// The loop that writes a place's page. A project without its own takes the workspace Overview's.
struct PageWriter {
    loop_id: Option<Uuid>,
    is_workspace_writer: bool,
}

#[derive(Default)]
struct Named<'a> {
    issue_keys: Vec<&'a str>,
    epic_ids: Vec<Uuid>,
    release_ids: Vec<Uuid>,
    pull_request_ids: Vec<Uuid>,
}

pub async fn overview_view(
    workspace: &Workspace,
    project_id: Option<Uuid>,
    viewer_id: Uuid,
) -> laravel::Result<OverviewView> {
    let overview = find_overview(workspace.id, project_id).await?;
    let blocks = overview
        .as_ref()
        .map(|overview| overview.blocks.0.clone())
        .unwrap_or_default();
    let named = check_blocks(&blocks)?;
    let writer = page_writer(workspace.id, project_id, overview.as_ref()).await?;
    let loop_ = match writer.loop_id {
        Some(loop_id) => Some(loop_view(workspace, loop_id).await?),
        None => None,
    };
    let is_agent_offline = match loop_.as_ref().and_then(|loop_| loop_.agent.as_ref()) {
        Some(agent) => !laravel::resolve::<RunnerRegistry>().await?.accepts_work(&RunnerKey {
            workspace_id: workspace.id,
            user_id: agent.user_id,
        }),
        None => false,
    };

    Ok(OverviewView {
        written_at: overview.as_ref().and_then(|overview| overview.written_at),
        title: overview.and_then(|overview| overview.title),
        loop_,
        is_workspace_writer: writer.is_workspace_writer,
        is_agent_offline,
        waiting: waiting(workspace.id, project_id, viewer_id).await?,
        epics: live_epics(workspace.id, project_id, Some(&named.epic_ids)).await?,
        pull_requests: pull_requests(workspace.id, project_id, Some(&named.pull_request_ids), None).await?,
        releases: releases(workspace.id, project_id, Some(&named.release_ids), None).await?,
        projects: match project_id {
            Some(_) => Vec::new(),
            None => written_projects(workspace.id).await?,
        },
        blocks,
    })
}

pub async fn set_overview_writer(
    workspace_id: Uuid,
    user: &User,
    project: Option<&Project>,
    writer: OverviewWriter,
) -> laravel::Result<()> {
    let change = LoopChange {
        instructions: Sometimes::Present(Some(writer.instructions)),
        agent_id: Sometimes::Present(writer.agent_id),
        recurrence: Sometimes::Present(writer.recurrence),
        starts_on: Sometimes::Present(writer.starts_on),
        ..Default::default()
    };
    change.validate().await?;

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let project_id = project.map(|project| project.id);
        let overview = find_overview(workspace_id, project_id).await?;

        let loop_id = match overview.as_ref().and_then(|overview| overview.loop_id) {
            Some(loop_id) => {
                let agent_id = find_loop(workspace_id, Some(loop_id))
                    .await?
                    .and_then(|loop_| loop_.agent_id);
                let has_agent = match agent_id {
                    Some(agent_id) => find_active_agent(workspace_id, agent_id).await?.is_some(),
                    None => false,
                };
                // A paused Overview stays paused, but one whose agent was removed starts again with the new one.
                let enabled = if has_agent {
                    Sometimes::Missing
                } else {
                    Sometimes::Present(true)
                };
                update_loop(workspace_id, user, loop_id, LoopChange { enabled, ..change }).await?;

                loop_id
            }
            None => {
                let title = project.map_or("Overview".to_owned(), |project| format!("Overview of {}", project.name));
                let new_loop = LoopChange {
                    title: Sometimes::Present(Some(title)),
                    project_id: Sometimes::Present(project_id),
                    enabled: Sometimes::Present(true),
                    ..change
                };

                create_loop(workspace_id, user, new_loop).await?
            }
        };

        let (overview_id, action) = match overview {
            Some(mut overview) => {
                update!(overview { loop_id: Some(loop_id) }).await?;

                (overview.id, Action::Update)
            }
            None => {
                let overview = create!(Overview {
                    workspace_id,
                    project_id,
                    loop_id: Some(loop_id),
                })
                .await?;

                (overview.id, Action::Insert)
            }
        };

        record_change(tx, workspace_id, &[overview_change(overview_id, action)]).await
    })
    .await?;

    Ok(())
}

/// False when the caller is not the agent of the Overview's loop.
pub async fn write_overview(
    workspace_id: Uuid,
    agent_id: Uuid,
    project_id: Option<Uuid>,
    title: &str,
    blocks: Vec<OverviewBlock>,
) -> laravel::Result<bool> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let overview = find_overview(workspace_id, project_id).await?;
        let writer = page_writer(workspace_id, project_id, overview.as_ref()).await?;
        let writer_agent_id = find_loop(workspace_id, writer.loop_id)
            .await?
            .and_then(|loop_| loop_.agent_id);
        if writer_agent_id != Some(agent_id) {
            return Ok(false);
        }

        let title = title.trim();
        if title.is_empty() || title.chars().count() > MAX_TITLE_CHARS || title.chars().any(is_hidden) {
            invalid!(title => format!("Write one line of 1 to {MAX_TITLE_CHARS} characters."));
        }
        check_page(workspace_id, project_id, &blocks).await?;

        let (mut overview, action) = match overview {
            Some(overview) => (overview, Action::Update),
            None => {
                let overview = create!(Overview {
                    workspace_id,
                    project_id,
                })
                .await?;

                (overview, Action::Insert)
            }
        };
        update!(overview {
            title: Some(title.to_owned()),
            blocks: Json(blocks),
            author_id: Some(agent_id),
            written_at: Some(laravel::now().timestamp()),
        })
        .await?;
        record_change(tx, workspace_id, &[overview_change(overview.id, action)]).await?;

        Ok(true)
    })
    .await
}

/// Everything an agent needs to write the next page.
pub async fn overview_digest(workspace_id: Uuid, project_id: Option<Uuid>) -> laravel::Result<Value> {
    let overview = find_overview(workspace_id, project_id).await?;
    let written_at = overview.as_ref().and_then(|overview| overview.written_at);
    let since = laravel::now().timestamp().checked_sub((DIGEST_DAYS * 24).hours())?;
    let writer = page_writer(workspace_id, project_id, overview.as_ref()).await?;
    let owner_id = find_loop(workspace_id, writer.loop_id)
        .await?
        .map(|loop_| loop_.owner_id);
    let waiting = match owner_id {
        Some(owner_id) => waiting(workspace_id, project_id, owner_id).await?,
        None => Vec::new(),
    };
    let pull_requests: Vec<Value> = pull_requests(workspace_id, project_id, None, Some(since))
        .await?
        .into_iter()
        .map(|row| {
            json!({
                "pull_request_id": row.pull_request_id,
                "number": row.number,
                "title": row.title,
                "state": row.state,
                "issue_key": row.issue_key,
            })
        })
        .collect();

    let mut digest = json!({
        "title": overview.as_ref().and_then(|overview| overview.title.as_deref()),
        "blocks": overview.as_ref().map_or(&[][..], |overview| &overview.blocks.0),
        "written_at": written_at,
        "since": since,
        "finished_issues": finished_issues(workspace_id, project_id, since).await?,
        "issues_in_progress": open_issues(workspace_id, project_id, "started").await?,
        "next_issues": open_issues(workspace_id, project_id, "unstarted").await?,
        "epics": live_epics(workspace_id, project_id, None).await?,
        "pull_requests": pull_requests,
        "releases": releases(workspace_id, project_id, None, Some(since)).await?,
        "waiting": waiting,
    });
    if project_id.is_none() {
        digest["projects"] = json!(projects_without_writer(workspace_id).await?);
    }

    Ok(digest)
}

async fn find_overview(workspace_id: Uuid, project_id: Option<Uuid>) -> laravel::Result<Option<Overview>> {
    let place = match project_id {
        Some(project_id) => Overview::project_id.eq(project_id),
        None => Overview::project_id.is_null(),
    };

    Overview::first_where(Overview::workspace_id.eq(workspace_id) & place).await
}

async fn page_writer(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    overview: Option<&Overview>,
) -> laravel::Result<PageWriter> {
    let own_loop_id = overview.and_then(|overview| overview.loop_id);
    if own_loop_id.is_some() || project_id.is_none() {
        return Ok(PageWriter {
            loop_id: own_loop_id,
            is_workspace_writer: false,
        });
    }

    let loop_id = find_overview(workspace_id, None)
        .await?
        .and_then(|overview| overview.loop_id);

    Ok(PageWriter {
        loop_id,
        is_workspace_writer: loop_id.is_some(),
    })
}

async fn find_loop(workspace_id: Uuid, loop_id: Option<Uuid>) -> laravel::Result<Option<Loop>> {
    let Some(loop_id) = loop_id else {
        return Ok(None);
    };

    Loop::first_where(Loop::workspace_id.eq(workspace_id) & Loop::id.eq(loop_id)).await
}

async fn check_page(workspace_id: Uuid, project_id: Option<Uuid>, blocks: &[OverviewBlock]) -> laravel::Result<()> {
    let named = check_blocks(blocks)?;
    if serde_json::to_string(blocks)?.len() > MAX_BLOCKS_BYTES {
        invalid!(blocks => "The page is larger than 60 KB.");
    }

    let epics = live_epics(workspace_id, project_id, Some(&named.epic_ids)).await?;
    ensure_found("epic", &named.epic_ids, epics.iter().map(|epic| epic.epic_id))?;
    let releases = releases(workspace_id, project_id, Some(&named.release_ids), None).await?;
    ensure_found(
        "release",
        &named.release_ids,
        releases.iter().map(|release| release.release_id),
    )?;
    let pull_requests = pull_requests(workspace_id, project_id, Some(&named.pull_request_ids), None).await?;
    ensure_found(
        "pull request",
        &named.pull_request_ids,
        pull_requests.iter().map(|row| row.pull_request_id),
    )?;
    let issue_keys = live_issue_keys(workspace_id, project_id, &named.issue_keys).await?;
    ensure_found("issue", &named.issue_keys, issue_keys.iter().map(String::as_str))
}

/// Checks each block's limits and collects what the id lists and the list links name.
fn check_blocks(blocks: &[OverviewBlock]) -> laravel::Result<Named<'_>> {
    ensure_at_most("A page", blocks.len(), MAX_BLOCKS, "blocks")?;
    let mut named = Named::default();

    for block in blocks {
        let (heading, ids, named_ids) = match block {
            OverviewBlock::List { heading, items, .. } => {
                ensure_between(
                    "A list heading",
                    heading.trim().chars().count(),
                    MAX_HEADING_CHARS,
                    "characters",
                )?;
                ensure_between("A list", items.len(), MAX_LIST_ITEMS, "items")?;
                for item in items {
                    ensure_between(
                        "A list item",
                        item.text.trim().chars().count(),
                        MAX_ITEM_CHARS,
                        "characters",
                    )?;
                    let Some(link) = &item.link else { continue };
                    let (kind, id) = link.split_once(':').unwrap_or_default();
                    if kind == "issue" {
                        named.issue_keys.push(id);
                        continue;
                    }
                    let ids = match kind {
                        "epic" => Some(&mut named.epic_ids),
                        "release" => Some(&mut named.release_ids),
                        "pull_request" => Some(&mut named.pull_request_ids),
                        _ => None,
                    };
                    let (Some(ids), Ok(id)) = (ids, id.parse()) else {
                        invalid!(blocks => format!(
                            "'{link}' is not a link target. Use issue:DEN-12, epic:<id>, release:<id> or pull_request:<id>."
                        ));
                    };
                    ids.push(id);
                }
                continue;
            }
            OverviewBlock::Goals { heading, epic_ids, .. } => (heading, epic_ids, &mut named.epic_ids),
            OverviewBlock::PullRequests {
                heading,
                pull_request_ids,
                ..
            } => (heading, pull_request_ids, &mut named.pull_request_ids),
            OverviewBlock::Releases {
                heading, release_ids, ..
            } => (heading, release_ids, &mut named.release_ids),
        };
        let heading_chars = heading.as_ref().map_or(0, |heading| heading.chars().count());
        ensure_at_most("A heading", heading_chars, MAX_HEADING_CHARS, "characters")?;
        ensure_at_most("A block", ids.len(), MAX_IDS, "ids")?;
        named_ids.extend(ids);
    }

    Ok(named)
}

fn ensure_at_most(subject: &str, count: usize, limit: usize, unit: &str) -> laravel::Result<()> {
    if count > limit {
        invalid!(blocks => format!("{subject} has at most {limit} {unit}."));
    }

    Ok(())
}

fn ensure_between(subject: &str, count: usize, limit: usize, unit: &str) -> laravel::Result<()> {
    if count == 0 || count > limit {
        invalid!(blocks => format!("{subject} has 1 to {limit} {unit}."));
    }

    Ok(())
}

fn ensure_found<T: std::hash::Hash + Eq + std::fmt::Display>(
    kind: &str,
    named: &[T],
    found: impl Iterator<Item = T>,
) -> laravel::Result<()> {
    let found: HashSet<T> = found.collect();
    if let Some(missing) = named.iter().find(|name| !found.contains(name)) {
        invalid!(blocks => format!("There is no live {kind} '{missing}' in this Overview's place."));
    }

    Ok(())
}

async fn live_issue_keys(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    issue_keys: &[&str],
) -> laravel::Result<Vec<String>> {
    // The query casts the number to an integer, so a key without one names no issue and stays out.
    let candidates: Vec<&str> = issue_keys
        .iter()
        .copied()
        .filter(|key| {
            key.split_once('-')
                .is_some_and(|(_, number)| number.parse::<i32>().is_ok_and(|number| number > 0))
        })
        .collect();
    if candidates.is_empty() {
        return Ok(Vec::new());
    }

    let candidates = Json(candidates);
    db::query!(
        "SELECT p.key || '-' || i.number \
         FROM jsonb_array_elements_text({candidates}) AS candidate(key) \
         JOIN projects p ON p.workspace_id = {workspace_id} AND p.key = split_part(candidate.key, '-', 1) \
         JOIN issues i ON i.workspace_id = {workspace_id} AND i.project_id = p.id \
            AND i.number = split_part(candidate.key, '-', 2)::integer \
         WHERE i.deleted_at IS NULL AND ({project_id}::uuid IS NULL OR i.project_id = {project_id})"
    )
    .select_as::<String>()
    .await
}

async fn pull_requests(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    ids: Option<&[Uuid]>,
    since: Option<Timestamp>,
) -> laravel::Result<Vec<OverviewPullRequest>> {
    if ids.is_some_and(<[Uuid]>::is_empty) {
        return Ok(Vec::new());
    }

    let limit = ids.map_or(DIGEST_LIMIT, |ids| ids.len() as i64);
    let ids = ids.map(joined_ids);

    db::query!(
        "SELECT * FROM ( \
             SELECT DISTINCT ON (pr.id) pr.id AS pull_request_id, p.key AS project_key, \
                    p.key || '-' || i.number AS issue_key, pr.title, pr.number, \
                    'https://github.com/' || r.path || '/pull/' || pr.number AS url, pr.state, pr.updated_at \
             FROM pull_requests pr \
             JOIN repositories r ON r.id = pr.repository_id AND r.workspace_id = pr.workspace_id \
             JOIN pull_request_issues links ON links.pull_request_id = pr.id \
             JOIN issues i ON i.id = links.issue_id AND i.workspace_id = pr.workspace_id AND i.deleted_at IS NULL \
             JOIN projects p ON p.id = i.project_id \
             WHERE pr.workspace_id = {workspace_id} \
               AND ({project_id}::uuid IS NULL OR i.project_id = {project_id}) \
               AND ({ids}::text IS NULL OR pr.id = ANY(string_to_array({ids}, ',')::uuid[])) \
               AND ({since}::timestamptz IS NULL OR pr.state IN ('draft', 'open') OR pr.updated_at >= {since}) \
             ORDER BY pr.id, p.key, i.number \
         ) linked \
         ORDER BY updated_at DESC, pull_request_id LIMIT {limit}"
    )
    .select_as::<OverviewPullRequest>()
    .await
}

async fn releases(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    ids: Option<&[Uuid]>,
    since: Option<Timestamp>,
) -> laravel::Result<Vec<OverviewRelease>> {
    if ids.is_some_and(<[Uuid]>::is_empty) {
        return Ok(Vec::new());
    }

    let limit = ids.map_or(DIGEST_LIMIT, |ids| ids.len() as i64);
    let ids = ids.map(joined_ids);

    db::query!(
        "SELECT r.id AS release_id, p.key AS project_key, COALESCE(r.name, r.version) AS name, \
                r.target_date, CASE WHEN r.stage = 'released' THEN r.released_on END AS released_on \
         FROM releases r JOIN projects p ON p.id = r.project_id \
         WHERE r.workspace_id = {workspace_id} AND r.deleted_at IS NULL AND r.stage <> 'canceled' \
           AND ({project_id}::uuid IS NULL OR r.project_id = {project_id}) \
           AND ({ids}::text IS NULL OR r.id = ANY(string_to_array({ids}, ',')::uuid[])) \
           AND ({since}::timestamptz IS NULL OR r.stage <> 'released' \
                OR r.released_on >= ({since}::timestamptz AT TIME ZONE 'UTC')::date) \
         ORDER BY released_on DESC NULLS FIRST, r.target_date NULLS LAST, r.id LIMIT {limit}"
    )
    .select_as::<OverviewRelease>()
    .await
}

async fn finished_issues(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    since: Timestamp,
) -> laravel::Result<Vec<FinishedIssue>> {
    db::query!(
        "SELECT p.key || '-' || i.number AS key, i.title, e.title AS epic_title, moved.at AS done_at \
         FROM issues i \
         JOIN statuses s ON s.id = i.status_id AND s.category = 'completed' \
         JOIN projects p ON p.id = i.project_id \
         LEFT JOIN epics e ON e.id = i.epic_id AND e.deleted_at IS NULL \
         CROSS JOIN LATERAL ( \
             SELECT COALESCE(max(a.created_at), i.created_at) AS at FROM activity a \
             WHERE a.issue_id = i.id AND a.kind = 'issue.changed' AND a.data ->> 'field' = 'status_id' \
         ) moved \
         WHERE i.workspace_id = {workspace_id} AND i.deleted_at IS NULL \
           AND ({project_id}::uuid IS NULL OR i.project_id = {project_id}) \
           AND i.updated_at >= {since} AND moved.at >= {since} \
         ORDER BY moved.at DESC, i.id LIMIT {DIGEST_LIMIT}"
    )
    .select_as::<FinishedIssue>()
    .await
}

async fn open_issues(workspace_id: Uuid, project_id: Option<Uuid>, category: &str) -> laravel::Result<Vec<OpenIssue>> {
    db::query!(
        "SELECT p.key || '-' || i.number AS key, i.title, e.title AS epic_title \
         FROM issues i \
         JOIN statuses s ON s.id = i.status_id AND s.category = {category} \
         JOIN projects p ON p.id = i.project_id \
         LEFT JOIN epics e ON e.id = i.epic_id AND e.deleted_at IS NULL \
         WHERE i.workspace_id = {workspace_id} AND i.deleted_at IS NULL \
           AND ({project_id}::uuid IS NULL OR i.project_id = {project_id}) \
         ORDER BY NULLIF(i.priority, 0) NULLS LAST, i.updated_at DESC, i.id LIMIT {DIGEST_LIMIT}"
    )
    .select_as::<OpenIssue>()
    .await
}

async fn projects_without_writer(workspace_id: Uuid) -> laravel::Result<Vec<CoveredProject>> {
    db::query!(
        "SELECT p.key, p.name FROM projects p \
         LEFT JOIN overviews o ON o.workspace_id = p.workspace_id AND o.project_id = p.id \
         WHERE p.workspace_id = {workspace_id} AND o.loop_id IS NULL \
         ORDER BY o.written_at NULLS FIRST, p.key LIMIT {DIGEST_LIMIT}"
    )
    .select_as::<CoveredProject>()
    .await
}

async fn written_projects(workspace_id: Uuid) -> laravel::Result<Vec<OverviewProject>> {
    db::query!(
        "SELECT p.key, p.name, o.title FROM projects p \
         JOIN overviews o ON o.workspace_id = p.workspace_id AND o.project_id = p.id \
         WHERE p.workspace_id = {workspace_id} AND o.title IS NOT NULL \
         ORDER BY p.name, p.key LIMIT {DIGEST_LIMIT}"
    )
    .select_as::<OverviewProject>()
    .await
}

/// Issues in review assigned to the person, and the agents that ask them.
async fn waiting(workspace_id: Uuid, project_id: Option<Uuid>, user_id: Uuid) -> laravel::Result<Vec<Waiting>> {
    let limit = MAX_WAITING as i64;
    let reviews = db::query!(
        "SELECT p.key || '-' || i.number AS issue_key, i.title, p.key AS project_key, moved.at AS since, \
                COALESCE(( \
                    SELECT jsonb_agg(jsonb_build_object('number', pr.number, \
                               'url', 'https://github.com/' || r.path || '/pull/' || pr.number) ORDER BY pr.number) \
                    FROM pull_request_issues links \
                    JOIN pull_requests pr ON pr.id = links.pull_request_id AND pr.workspace_id = i.workspace_id \
                    JOIN repositories r ON r.id = pr.repository_id AND r.workspace_id = i.workspace_id \
                    WHERE links.issue_id = i.id \
                ), jsonb_build_array()) AS pull_requests \
         FROM issues i \
         JOIN statuses s ON s.id = i.status_id AND s.name = 'In Review' \
         JOIN projects p ON p.id = i.project_id \
         CROSS JOIN LATERAL ( \
             SELECT COALESCE(max(a.created_at), i.created_at) AS at FROM activity a \
             WHERE a.issue_id = i.id AND a.kind = 'issue.changed' AND a.data ->> 'field' = 'status_id' \
         ) moved \
         WHERE i.workspace_id = {workspace_id} AND i.assignee_id = {user_id} AND i.deleted_at IS NULL \
           AND ({project_id}::uuid IS NULL OR i.project_id = {project_id}) \
         ORDER BY moved.at, i.id LIMIT {limit}"
    )
    .select_as::<Review>()
    .await?;
    let answers = db::query!(
        "SELECT s.id AS session_id, q.body ->> 'question' AS question, agent.name AS agent_name, \
                p.key AS project_key, q.created_at AS since \
         FROM agent_sessions s \
         JOIN session_entries q ON q.workspace_id = s.workspace_id AND q.session_id = s.id \
             AND q.kind = 'question' AND q.body ->> 'answer' IS NULL \
         JOIN users agent ON agent.id = s.agent_id \
         LEFT JOIN projects p ON p.id = s.project_id \
         WHERE s.workspace_id = {workspace_id} AND s.started_by_id = {user_id} \
           AND s.status IN ('asking', 'error') AND s.closed_at IS NULL \
           AND ({project_id}::uuid IS NULL OR s.project_id = {project_id}) \
         ORDER BY q.created_at, s.id LIMIT {limit}"
    )
    .select_as::<Answer>()
    .await?;

    let mut waiting: Vec<Waiting> = reviews
        .into_iter()
        .map(Waiting::Review)
        .chain(answers.into_iter().map(Waiting::Answer))
        .collect();
    waiting.sort_by_key(Waiting::since);
    waiting.truncate(MAX_WAITING);

    Ok(waiting)
}

fn overview_change(overview_id: Uuid, action: Action) -> Change {
    Change {
        model: "overviews",
        id: overview_id,
        action,
    }
}
