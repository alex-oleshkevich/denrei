import { daysFromToday, sampleReleaseStatuses } from "@/test/sample-data"
import type { ListedRelease } from "./ReleasesList"
import type { IssueRefData, ReadinessReason, ReleaseStatusData } from "./release-parts"
import { releaseStatusData } from "./release-statuses-data"
import type { ReleaseActivity, ScopeIssue } from "./releases-data"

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

export const issueRef = (issue_id: string, issue_key: string, title: string, release?: string): IssueRefData => ({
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

export const sampleScopeReleases = sampleReleases.map(({ release_id, version }) => ({ release_id, version }))

export const sampleScopeIssue = (number: number, title: string, is_trashed = false): ScopeIssue => ({
    issue_id: `i${number}`,
    key: `MOB-${number}`,
    title,
    is_trashed,
})

export const sampleScopeEvent = (
    activity_id: string,
    actor_id: string,
    change: "added" | "removed",
    issues: ScopeIssue[],
    data: Record<string, unknown> = {},
    created_at = "2026-02-01T10:00:00Z",
): ReleaseActivity => ({
    activity_id,
    release_id: "r1",
    actor_id,
    kind: `release.issues_${change}`,
    data: { issue_ids: issues.map(({ issue_id }) => issue_id), count: issues.length, ...data },
    issues,
    created_at,
})
