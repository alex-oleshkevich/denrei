import type { PersonData } from "@denrei/kit/components/app/people"
import type { IssueType, StatusIconData } from "@/features/issues"
import { daysFromToday, sampleApps, samplePeople, sampleReleaseStatuses } from "@/test/sample-data"
import type { ReleaseIssueData } from "./ReleaseIssues"
import type { ListedRelease } from "./ReleasesList"
import type { IssueRefData, ReadinessReason, ReleaseStatusData } from "./release-parts"
import { releaseStatusData } from "./release-statuses-data"

// biome-ignore lint/a11y/useAnchorContent: the block renders the anchor's text
export const sampleLink = (id: string) => <a href={`#${id}`} />

export const LONG_TEXT =
    "Platform consolidation covering offline sync recovery, regional API routing and the mobile cold-start fixes"

const statuses = releaseStatusData(sampleReleaseStatuses)
const statusOf = (status_id: string) => statuses.find(({ id }) => id === status_id) as ReleaseStatusData

const release = (
    release_id: string,
    version: string,
    name: string | null,
    status_id: string,
    target: number | null,
    released: number | null = null,
): ListedRelease => ({
    release_id,
    version,
    name,
    stage: statusOf(status_id).stage,
    status: statusOf(status_id),
    target_date: target === null ? null : daysFromToday(target),
    released_on: released === null ? null : daysFromToday(released),
    link: sampleLink(release_id),
})

export const inProgressRelease = release("r1", "3.2", "December", "code-freeze", 2)
export const plannedRelease = release("r2", "3.3", null, "planned", 30)
export const releasedRelease = release("r4", "3.1", "November", "released", -22, -21)
export const canceledRelease = release("r5", "3.0.1", null, "canceled", null)

export const sampleReleases = [
    inProgressRelease,
    release("r6", "3.1.1", "Hotfix", "staging", -3),
    plannedRelease,
    release("r3", "4.0", "Spring", "planned", null),
    releasedRelease,
    canceledRelease,
]

const issueRef = (issue_id: string, issue_key: string, title: string, release?: string): IssueRefData => ({
    issue_id,
    issue_key,
    title,
    release,
    link: sampleLink(issue_id),
})

export const longIssueRef = issueRef("i301", "MOB-301", LONG_TEXT)

export const outsideIssues = [
    issueRef("i104", "MOB-104", "Retry backoff after reconnect"),
    issueRef("i112", "MOB-112", "Migrate cached attachments", "3.3 · Spring"),
]

export const sampleReasons: ReadinessReason[] = [
    { kind: "open_issue", issue: issueRef("i14", "MOB-14", "Fix crash on cold start") },
    {
        kind: "open_sub_issue",
        issue: issueRef("i12", "MOB-12", "Update the release checklist"),
        sub_issue: issueRef("i13", "MOB-13", "Verify store screenshots"),
    },
    { kind: "open_epic", epic_id: "e1", title: "Offline sync", issues: outsideIssues },
]

const [, grace, alan] = samplePeople

const appIds = (names: string[]) => sampleApps.filter((app) => names.includes(app.name)).map((app) => app.app_id)

const issue = (
    issue_id: string,
    title: string,
    type: IssueType,
    status: StatusIconData,
    apps: string[],
    assignee?: PersonData,
): ReleaseIssueData => ({
    issue_id,
    issue_key: `MOB-${issue_id.slice(1)}`,
    title,
    type,
    status,
    priority: 2,
    assignee,
    updated: "2h",
    app_ids: appIds(apps),
    link: sampleLink(issue_id),
})

const done: StatusIconData = { name: "Done", category: "completed" }
const started: StatusIconData = { name: "In progress", category: "started" }
const todo: StatusIconData = { name: "Todo", category: "unstarted" }

export const longIssue = issue("i40", LONG_TEXT, "task", done, [], grace)

export const sampleIssues = [
    issue("i12", "Update the release checklist", "task", done, [], grace),
    issue("i14", "Fix crash on cold start", "bug", started, ["Android"], alan),
    issue("i18", "Send the version handshake header", "task", done, ["Android", "iOS"], grace),
    issue("i21", "Show the release banner on the landing page", "task", todo, ["Web"]),
]
