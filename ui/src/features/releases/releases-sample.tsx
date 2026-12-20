import type { PersonData } from "@denrei/kit/components/app/people"
import type { IssueType, StatusIconData } from "@/features/issues"
import type { ReleaseIssueData } from "./ReleaseIssues"
import type { ListedRelease } from "./ReleasesList"
import type { IssueRefData, ReadinessReason, ReleaseStage } from "./release-parts"

const MS_PER_DAY = 86_400_000

export const daysFromToday = (days: number) => new Date(Date.now() + days * MS_PER_DAY).toLocaleDateString("en-CA")

// biome-ignore lint/a11y/useAnchorContent: the block renders the anchor's text
export const sampleLink = (id: string) => <a href={`#${id}`} />

export const LONG_TEXT =
    "Platform consolidation covering offline sync recovery, regional API routing and the mobile cold-start fixes"

const release = (
    release_id: string,
    version: string,
    name: string | null,
    stage: ReleaseStage,
    target: number | null,
    released: number | null = null,
): ListedRelease => ({
    release_id,
    version,
    name,
    stage,
    target_date: target === null ? null : daysFromToday(target),
    released_on: released === null ? null : daysFromToday(released),
    link: sampleLink(release_id),
})

export const inProgressRelease = release("r1", "3.2", "December", "in_progress", 2)
export const plannedRelease = release("r2", "3.3", null, "planned", 30)
export const releasedRelease = release("r4", "3.1", "November", "released", -22, -21)
export const canceledRelease = release("r5", "3.0.1", null, "canceled", null)

export const sampleReleases = [
    inProgressRelease,
    plannedRelease,
    release("r3", "4.0", "Spring", "planned", null),
    releasedRelease,
    canceledRelease,
]

const issueRef = (issue_id: string, issue_key: string, title: string): IssueRefData => ({
    issue_id,
    issue_key,
    title,
    link: sampleLink(issue_id),
})

const retryBackoff = issueRef("i104", "MOB-104", "Retry backoff after reconnect")

export const longIssueRef = { ...retryBackoff, issue_id: "i301", title: LONG_TEXT }

export const outsideIssues = [retryBackoff, issueRef("i112", "MOB-112", "Migrate cached attachments")]

export const sampleReasons: ReadinessReason[] = [
    { kind: "open_issue", issue: issueRef("i14", "MOB-14", "Fix crash on cold start") },
    {
        kind: "open_sub_issue",
        issue: issueRef("i12", "MOB-12", "Update the release checklist"),
        sub_issue: issueRef("i13", "MOB-13", "Verify store screenshots"),
    },
    { kind: "open_epic", epic_id: "e1", title: "Offline sync", issues: outsideIssues },
]

const ada: PersonData = { name: "Ada Lovelace", hue: "indigo" }
const jonas: PersonData = { name: "Jonas Berg", hue: "teal" }

const issue = (
    issue_id: string,
    title: string,
    type: IssueType,
    status: StatusIconData,
    app_ids: string[],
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
    app_ids,
    link: sampleLink(issue_id),
})

const done: StatusIconData = { name: "Done", category: "completed" }
const started: StatusIconData = { name: "In progress", category: "started" }
const todo: StatusIconData = { name: "Todo", category: "unstarted" }

export const sampleApps = [
    { app_id: "android", name: "Android" },
    { app_id: "ios", name: "iOS" },
    { app_id: "web", name: "Web" },
]

const checklist = issue("i12", "Update the release checklist", "task", done, [], ada)

export const longIssue = { ...checklist, issue_id: "i40", issue_key: "MOB-40", title: LONG_TEXT }

export const sampleIssues = [
    checklist,
    issue("i14", "Fix crash on cold start", "bug", started, ["android"], jonas),
    issue("i18", "Send the version handshake header", "task", done, ["android", "ios"], ada),
    issue("i21", "Show the release banner on the landing page", "task", todo, ["web"]),
]
