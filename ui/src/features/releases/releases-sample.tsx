import type {
    ReadinessReason,
    ReleaseAppRef,
    ReleaseAppVersion,
    ReleaseEpicItem,
    ReleaseIssueItem,
    ReleaseSummary,
} from "./releases-data"

const ada = { name: "Ada Lovelace", hue: "indigo" } as const
const jonas = { name: "Jonas Berg", hue: "teal" } as const
// biome-ignore lint/a11y/useAnchorContent: RowTitleLink supplies the anchor text
const sampleLink = (hash: string) => <a href={hash} />

export const releaseInProgress: ReleaseSummary = {
    release_id: "r1",
    version: "3.2",
    name: "December",
    stage: "in_progress",
    target_date: "2026-12-22",
    released_on: null,
    link: sampleLink("#r1"),
}

export const releasePlanned: ReleaseSummary = {
    release_id: "r2",
    version: "3.3",
    name: null,
    stage: "planned",
    target_date: "2027-01-15",
    released_on: null,
    link: sampleLink("#r2"),
}

export const releaseReleased: ReleaseSummary = {
    release_id: "r3",
    version: "3.1",
    name: "November",
    stage: "released",
    target_date: "2026-11-30",
    released_on: "2026-11-29",
    link: sampleLink("#r3"),
}

export const releaseCanceled: ReleaseSummary = {
    release_id: "r4",
    version: "3.0.1-rc",
    name: "Hotfix candidate",
    stage: "canceled",
    target_date: null,
    released_on: null,
    link: sampleLink("#r4"),
}

export const sampleReleases: ReleaseSummary[] = [releaseInProgress, releasePlanned, releaseReleased, releaseCanceled]

export const sampleApps: ReleaseAppRef[] = [
    { app_id: "android", name: "android" },
    { app_id: "api", name: "API server" },
    { app_id: "landing", name: "landing" },
]

export const sampleAppVersions: ReleaseAppVersion[] = [
    { app_id: "android", name: "android", version: "3.2", live_version: "3.1" },
    { app_id: "api", name: "API server", version: "3.4.0", live_version: "3.3.2" },
    { app_id: "landing", name: "landing", version: "2026.12.2", live_version: null },
]

export const epicOfflineSync: ReleaseEpicItem = {
    epic_id: "e1",
    title: "Offline sync",
    hue: "teal",
    state: "in_progress",
    completed_issues: 3,
    counted_issues: 4,
    outside_open_issues: [
        { issue_id: "i9", key: "MOB-104", title: "Retry backoff after reconnect" },
        { issue_id: "i10", key: "MOB-112", title: "Migrate cached attachments" },
    ],
    link: sampleLink("#e1"),
}

export const sampleReleaseEpics: ReleaseEpicItem[] = [
    epicOfflineSync,
    {
        epic_id: "e2",
        title: "Onboarding refresh",
        hue: "green",
        state: "done",
        completed_issues: 5,
        counted_issues: 5,
        outside_open_issues: [],
        link: sampleLink("#e2"),
    },
]

export const issueNoApp: ReleaseIssueItem = {
    issue_id: "i1",
    issueKey: "MOB-12",
    title: "Update release checklist",
    type: "task",
    status: { name: "Done", category: "completed" },
    priority: 3,
    assignee: ada,
    updated: "2h",
    app_ids: [],
    link: sampleLink("#i1"),
}

export const sampleReleaseIssues: ReleaseIssueItem[] = [
    issueNoApp,
    {
        issue_id: "i2",
        issueKey: "MOB-14",
        title: "Fix crash on cold start",
        type: "bug",
        status: { name: "In progress", category: "started" },
        priority: 1,
        assignee: jonas,
        updated: "30m",
        app_ids: ["android"],
        link: sampleLink("#i2"),
    },
    {
        issue_id: "i3",
        issueKey: "MOB-18",
        title: "Version handshake header",
        type: "task",
        status: { name: "Done", category: "completed" },
        priority: 2,
        assignee: ada,
        updated: "1d",
        app_ids: ["android", "api"],
        link: sampleLink("#i3"),
    },
    {
        issue_id: "i4",
        issueKey: "MOB-21",
        title: "Publish release banner",
        type: "task",
        status: { name: "Todo", category: "unstarted" },
        priority: 4,
        updated: "3d",
        app_ids: ["landing"],
        link: sampleLink("#i4"),
    },
]

export const sampleNotReadyReasons: ReadinessReason[] = [
    { kind: "open_issue", key: "MOB-14", title: "Fix crash on cold start" },
    {
        kind: "epic_not_done",
        title: "Offline sync",
        outside_issues: [
            { issue_id: "i9", key: "MOB-104", title: "Retry backoff after reconnect" },
            { issue_id: "i10", key: "MOB-112", title: "Migrate cached attachments" },
        ],
    },
    { kind: "open_sub_issue", parent_key: "MOB-12", key: "MOB-13", title: "Verify store screenshots" },
]

export const LONG_NAME =
    "December platform consolidation release covering offline sync recovery, regional API routing, and mobile startup fixes"
