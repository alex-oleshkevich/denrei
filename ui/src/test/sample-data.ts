import type { PersonData } from "@denrei/kit/components/app/people"
import { localDay } from "@denrei/kit/lib/dates"
import type { AppConfig, CurrentUser, WorkspaceMembership } from "@/auth/queries"
import type { AppVersionView, AppView, DeliveryStatusView } from "@/features/apps"
import {
    type ActivityData,
    type CommentData,
    type CriterionData,
    type EpicData,
    type IssueData,
    type StatusData,
    type WorkspaceLabel,
    withStartedFill,
} from "@/features/issues"
import type { IssueSpendData } from "@/features/issues/issue-spend-data"
import type { ProjectPullRequest } from "@/features/issues/pull-requests-data"
import type { ProjectData } from "@/features/projects"
import type { ReleaseActivity, ReleaseDetail, ReleaseView } from "@/features/releases"
import { releaseStatusData } from "@/features/releases/release-statuses-data"
import type { RunnerData, WorkspaceMemberData } from "@/features/settings"
import type { McpServer, McpTool } from "@/features/settings/mcp/mcp-servers-data"
import { WEBHOOK_EVENT_GROUPS, type Webhook, type WebhookDelivery } from "@/features/settings/webhooks/webhooks-data"

export const sampleWorkspaces: WorkspaceMembership[] = [
    { workspace_id: "01900000-0000-7000-8000-000000000001", name: "Acme Studio", slug: "acme", role: "owner" },
    { workspace_id: "01900000-0000-7000-8000-000000000002", name: "Globex", slug: "globex", role: "member" },
]

export const sampleUser: CurrentUser = {
    user_id: "01900000-0000-7000-8000-0000000000a1",
    name: "Sample User",
    email: "sample.user@example.com",
    email_on_agent_stop: true,
    workspaces: sampleWorkspaces,
}

export const sampleUserWithoutWorkspace: CurrentUser = { ...sampleUser, workspaces: [] }

export const sampleConfigs: Record<AppConfig["auth_mode"], AppConfig> = {
    none: { auth_mode: "none", signup_open: false, clerk_publishable_key: null },
    password: { auth_mode: "password", signup_open: true, clerk_publishable_key: null },
    clerk: {
        auth_mode: "clerk",
        signup_open: true,
        clerk_publishable_key: "pk_test_storybook",
    },
}

const sampleProject = (project_id: string, key: string, name: string, hue: ProjectData["hue"]): ProjectData => ({
    project_id,
    key,
    name,
    hue,
    close_on_merge: true,
    require_passed_criteria: true,
    wake_on_ci_errors: false,
    wake_on_reviews: false,
    repositories: [],
    version_scheme: "none",
    calver_format: "YYYYMMDD.PATCH",
})

export const sampleProjects: ProjectData[] = [
    sampleProject("01900000-0000-7000-8000-0000000000b1", "API", "API", "teal"),
    sampleProject("01900000-0000-7000-8000-0000000000b2", "MOB", "Mobile app", "purple"),
    sampleProject("01900000-0000-7000-8000-0000000000b3", "PAY", "Payments", "blue"),
]

export const tenProjects: ProjectData[] = [
    ...sampleProjects,
    sampleProject("01900000-0000-7000-8000-0000000000b4", "WEB", "Marketing site", "amber"),
    sampleProject("01900000-0000-7000-8000-0000000000b5", "DS", "Design system", "pink"),
    sampleProject("01900000-0000-7000-8000-0000000000b6", "DATA", "Data platform", "indigo"),
    sampleProject("01900000-0000-7000-8000-0000000000b7", "INF", "Infrastructure", "orange"),
    sampleProject("01900000-0000-7000-8000-0000000000b8", "SUP", "Customer support", "red"),
    sampleProject("01900000-0000-7000-8000-0000000000b9", "INT", "Internal tools", "green"),
    sampleProject("01900000-0000-7000-8000-0000000000ba", "DOC", "Documentation", "blue"),
]

const MOB = "01900000-0000-7000-8000-0000000000b2"
const PAY = "01900000-0000-7000-8000-0000000000b3"

const STATUS_SEED: [string, StatusData["category"], number][] = [
    ["Backlog", "backlog", 1],
    ["Todo", "unstarted", 1],
    ["In Progress", "started", 1],
    ["Done", "completed", 1],
    ["Canceled", "canceled", 1],
    ["Duplicate", "duplicate", 1],
    ["Testing", "started", 2],
    ["In Review", "started", 3],
]

export const sampleStatuses: StatusData[] = withStartedFill(
    STATUS_SEED.map(([name, category, sort_order], index) => ({
        status_id: `01900000-0000-7000-8000-0000000001${index}0`,
        project_id: MOB,
        name,
        category,
        sort_order,
    })),
)

export const sampleMembers: WorkspaceMemberData[] = [
    {
        user_id: sampleUser.user_id,
        name: "Sample User",
        email: sampleUser.email,
        kind: "human",
        role: "owner",
        status: "active",
        joined_at: "2026-01-01T00:00:00Z",
    },
    {
        user_id: "01900000-0000-7000-8000-0000000000a2",
        name: "Grace Hopper",
        email: "grace@example.com",
        kind: "human",
        role: "member",
        status: "active",
        joined_at: "2026-01-02T00:00:00Z",
    },
    {
        user_id: "01900000-0000-7000-8000-0000000000a3",
        name: "Alan Turing",
        email: "alan@example.com",
        kind: "human",
        role: "member",
        status: "active",
        joined_at: "2026-01-03T00:00:00Z",
    },
]

const mcpTool = (index: number, name: string, description: string, flags: Partial<McpTool> = {}): McpTool => ({
    tool_id: `01900000-0000-7000-8000-00000000070${index}`,
    name,
    description,
    is_enabled: true,
    is_read_only: false,
    is_destructive: false,
    ...flags,
})

const mcpServer = (index: number, server: Partial<McpServer>): McpServer => ({
    mcp_server_id: `01900000-0000-7000-8000-0000000006a${index}`,
    name: "GitHub",
    handle: "github",
    url: "https://api.githubcopilot.com/mcp/",
    auth_kind: "oauth",
    status: "connected",
    project_ids: null,
    all_tools: true,
    connected_by: null,
    last_error: null,
    tools: [
        mcpTool(1, "search_issues", "Search issues across repositories by query text.", { is_read_only: true }),
        mcpTool(2, "create_pull_request", "Open a new pull request from an existing branch."),
        mcpTool(
            3,
            "delete_branch_and_close_every_pull_request_that_targets_it",
            "Permanently delete a remote branch, close the pull requests that target it and notify their authors.",
            { is_enabled: false, is_destructive: true },
        ),
    ],
    ...server,
})

export const sampleMcpServers = [
    mcpServer(1, { connected_by: "01900000-0000-7000-8000-0000000000a2" }),
    mcpServer(2, {
        name: "Linear",
        handle: "linear",
        url: "https://mcp.linear.app/mcp",
        status: "reconnect_needed",
        last_error: "OAuth refresh token expired. Reconnect to authorize again.",
    }),
    mcpServer(3, {
        name: "Enterprise release orchestration and developer productivity MCP server",
        handle: "release",
        url: "https://extremely-long-subdomain-for-staging-cluster.internal.example.com/mcp/v2",
        auth_kind: "headers",
        status: "unreachable",
        project_ids: [MOB],
        last_error:
            "TLS handshake failed with extremely-long-subdomain-for-staging-cluster.internal.example.com:443 after an unexpected EOF.",
    }),
    mcpServer(4, {
        name: "Docs search",
        handle: "docs",
        url: "https://docs.example.com/mcp",
        auth_kind: "none",
        status: "not_connected",
        tools: [],
    }),
] as const

const PERSON_HUES: PersonData["hue"][] = ["indigo", "teal", "amber"]

export const samplePeople: PersonData[] = sampleMembers.map(({ name }, index) => ({
    name,
    hue: PERSON_HUES[index] ?? "indigo",
}))

/** Today's calendar day moved by `days`, "2026-12-20". */
export function daysFromToday(days: number) {
    const date = new Date()
    date.setDate(date.getDate() + days)
    return localDay(date)
}

const LABEL_SEED: [string, WorkspaceLabel["hue"], string | null, string | null][] = [
    ["Bug", "red", null, null],
    ["Performance", "amber", null, null],
    ["Frontend", "blue", "Area", null],
    ["Backend", "teal", "Area", null],
    ["iOS", "purple", null, MOB],
    ["Legacy", "orange", null, null],
    ["Refunds", "green", null, PAY],
]

const APP_SEED: [string, string | null, string | null][] = [
    ["Web", "3.2.0", "2026-12-03"],
    ["iOS", "3.1.4", "2026-11-26"],
    ["Android", "3.1.2", "2026-11-19"],
    ["Desktop", null, null],
    ["Public API", "2026.12.1", "2026-12-10"],
]

export const sampleApps: AppView[] = APP_SEED.map(([name, live_version, live_released_on], index) => ({
    app_id: `01900000-0000-7000-8000-0000000004${index}0`,
    project_id: MOB,
    name,
    live_version,
    live_released_on,
    created_at: "2026-02-01T10:00:00Z",
    updated_at: "2026-02-01T10:00:00Z",
}))

const DELIVERY_PRESETS = {
    web: [
        ["Pending", "pending"],
        ["Deploying", "active"],
        ["Deployed", "live"],
        ["Failed", "failed"],
    ],
    store: [
        ["Pending", "pending"],
        ["Submitted", "active"],
        ["In review", "active"],
        ["Approved", "active"],
        ["Released", "live"],
        ["Rejected", "failed"],
    ],
} as const

export const sampleDeliveryStatuses = (app_id: string, preset: keyof typeof DELIVERY_PRESETS): DeliveryStatusView[] =>
    DELIVERY_PRESETS[preset].map(([name, category], index) => ({
        delivery_status_id: `${app_id}-${index}`,
        project_id: MOB,
        app_id,
        name,
        category,
        sort_order: index + 1,
    }))

const sampleAppVersion = (
    index: number,
    version: string,
    released_on: string,
    release: string | null,
    actor: number,
): AppVersionView => ({
    app_version_id: `01900000-0000-7000-8000-00000000050${index}`,
    version,
    released_on,
    release,
    actor_id: sampleMembers[actor]?.user_id ?? sampleUser.user_id,
    on_behalf_of: null,
    created_at: `${released_on}T10:00:00Z`,
})

const WEB_HISTORY = [
    sampleAppVersion(1, "3.2.0", "2026-12-03", "3.2 · December", 1),
    sampleAppVersion(2, "3.1.1", "2026-11-12", null, 2),
    sampleAppVersion(3, "3.1.0", "2026-10-29", "3.1 · November", 0),
]

export const sampleAppVersions: Record<string, AppVersionView[]> = Object.fromEntries(
    sampleApps.map(({ app_id, name, live_version, live_released_on }, index) => {
        if (name === "Web") return [app_id, WEB_HISTORY]
        if (!live_version || !live_released_on) return [app_id, []]
        return [app_id, [sampleAppVersion(index + 3, live_version, live_released_on, null, 0)]]
    }),
)

export const sampleLabels: WorkspaceLabel[] = LABEL_SEED.map(([name, hue, group_name, project_id], index) => ({
    label_id: `01900000-0000-7000-8000-0000000002${index}0`,
    project_id,
    name,
    hue,
    group_name,
    description: "",
    archived_at: name === "Legacy" ? "2026-01-15T10:00:00Z" : null,
}))

const SAMPLE_TITLES = [
    "Login button does nothing on Safari",
    "Add CSV export to the invoices table",
    "Checkout fails when the cart holds more than twenty items and the shipping address includes a very long second line that wraps",
    "Rename the onboarding checklist",
    "Webhook retries should back off exponentially",
]

export function sampleIssuesFor(count: number, project_id = MOB): IssueData[] {
    return Array.from({ length: count }, (_, index) => ({
        issue_id: `01900000-0000-7000-8000-${String(index + 1).padStart(12, "0")}`,
        project_id,
        number: count - index,
        type: index % 4 === 0 ? "bug" : "task",
        title: SAMPLE_TITLES[index % SAMPLE_TITLES.length] ?? "Untitled",
        description: "",
        status_id: sampleStatuses[index % 4]?.status_id ?? "",
        priority: index % 5,
        assignee_id: index % 3 === 0 ? null : (sampleMembers[index % sampleMembers.length]?.user_id ?? null),
        delegate_id: null,
        reporter_id: sampleUser.user_id,
        parent_id: null,
        epic_id: null,
        release_id: null,
        app_ids: [],
        label_ids: [],
        created_at: "2026-02-01T10:00:00Z",
        updated_at: `2026-02-0${(index % 8) + 1}T10:00:00Z`,
        deleted_at: null,
    }))
}

const sampleEpic = (epic_id: string, title: string, hue: EpicData["hue"], state: EpicData["state"]): EpicData => ({
    epic_id,
    project_id: MOB,
    title,
    description: "",
    lead_id: null,
    start_date: null,
    target_date: null,
    hue,
    state,
    counted_issues: 0,
    completed_issues: 0,
    category_counts: { backlog: 0, unstarted: 0, started: 0, completed: 0, canceled: 0, duplicate: 0 },
    created_at: "2026-02-01T10:00:00Z",
    updated_at: "2026-02-01T10:00:00Z",
})

export const sampleEpics: EpicData[] = [
    sampleEpic("e1", "Offline sync", "teal", "in_progress"),
    sampleEpic("e2", "Payments v2", "green", "planned"),
    sampleEpic(
        "e3",
        "Onboarding redesign with a very long title that has to truncate in the property row and the chip",
        "purple",
        "planned",
    ),
]

export const sampleCriteria: CriterionData[] = [
    { criterion_id: "01900000-0000-7000-8000-0000000000c1", text: "Passes the Okta SCIM validator", status: "open" },
    {
        criterion_id: "01900000-0000-7000-8000-0000000000c2",
        text: "Deprovisioned users lose sessions within 60s",
        status: "passed",
    },
    {
        criterion_id: "01900000-0000-7000-8000-0000000000c3",
        text: "Bearer token is scoped to one workspace",
        status: "failed",
    },
    {
        criterion_id: "01900000-0000-7000-8000-0000000000c4",
        text: "Groups endpoint pages beyond 100 members",
        status: "open",
    },
]

export const sampleIssues = sampleIssuesFor(12)
export const sampleIssue = sampleIssues[0] as IssueData

const SAMPLE_PULL_REQUESTS = [
    ["open", "passing"],
    null,
    ["open", "running"],
    ["open", "failing"],
    ["closed", null],
    ["draft", null],
    ["merged", "passing"],
    ["open", null],
] as const

export const sampleProjectPullRequests: ProjectPullRequest[] = sampleIssues.flatMap((issue, index) => {
    const sample = SAMPLE_PULL_REQUESTS[index % SAMPLE_PULL_REQUESTS.length]
    if (!sample) return []
    const [state, checks] = sample
    const number = 80 + index
    const link = `https://github.com/acme/mobile/pull/${number}`
    return [{ issue_id: issue.issue_id, state, checks, number, title: issue.title, link, code_host_state: "active" }]
})

const SAMPLE_SPEND: IssueSpendData[] = [
    { tokens: { input: 698_000, output: 62_000, cached_input: 2_100_000 }, cost_usd: 4.96, is_cost_partial: false },
    { tokens: { input: 412_000, output: 38_000, cached_input: 1_200_000 }, cost_usd: 3.12, is_cost_partial: true },
    { tokens: { input: 520_000, output: 61_000, cached_input: 1_800_000 }, cost_usd: null, is_cost_partial: false },
]

/** Every fourth issue has no spend. */
export const sampleProjectSpend = sampleIssues.flatMap(({ issue_id }, index) => {
    const spend = SAMPLE_SPEND[index % (SAMPLE_SPEND.length + 1)]
    return spend ? [{ issue_id, ...spend }] : []
})

export const sampleRichDescription = `Checkout breaks for [[user:${sampleMembers[1]?.user_id}]] since [[issue:${sampleIssues[1]?.issue_id}]] shipped.

## Steps to reproduce

1. Add twenty items to the cart.
2. Open checkout and pay.

\`\`\`ts
if (cart.items.length > 20) throw new Error("too many items")
\`\`\`
`

const GRACE = "01900000-0000-7000-8000-0000000000a2"
const ALAN = "01900000-0000-7000-8000-0000000000a3"

export const sampleActivity: ActivityData[] = [
    {
        activity_id: "01900000-0000-7000-8000-0000000003a1",
        issue_id: sampleIssue.issue_id,
        actor_id: sampleUser.user_id,
        kind: "issue.created",
        data: {},
        created_at: "2026-02-01T10:00:00Z",
    },
    {
        activity_id: "01900000-0000-7000-8000-0000000003a2",
        issue_id: sampleIssue.issue_id,
        actor_id: GRACE,
        kind: "issue.changed",
        data: { field: "status_id", from: sampleStatuses[0]?.status_id, to: sampleStatuses[1]?.status_id },
        created_at: "2026-02-03T09:00:00Z",
    },
]

export const sampleComments: CommentData[] = [
    {
        comment_id: "01900000-0000-7000-8000-0000000004c1",
        issue_id: sampleIssue.issue_id,
        parent_id: null,
        author_id: GRACE,
        body: `I can reproduce this on Safari 17. [[user:${ALAN}]] can you take a look?`,
        reactions: { "👍": [ALAN, sampleUser.user_id] },
        files: [],
        created_at: "2026-02-02T09:00:00Z",
    },
    {
        comment_id: "01900000-0000-7000-8000-0000000004c2",
        issue_id: sampleIssue.issue_id,
        parent_id: null,
        author_id: sampleUser.user_id,
        body: "Fixed in the **next** release.",
        reactions: {},
        files: [],
        created_at: "2026-02-04T12:00:00Z",
    },
    {
        comment_id: "01900000-0000-7000-8000-0000000004c3",
        issue_id: sampleIssue.issue_id,
        parent_id: "01900000-0000-7000-8000-0000000004c2",
        author_id: ALAN,
        body: "Thanks, closing the loop.",
        reactions: {},
        files: [],
        created_at: "2026-02-04T13:00:00Z",
    },
]

const MS_PER_MINUTE = 60_000
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * MS_PER_MINUTE).toISOString()

export const sampleRunners: RunnerData[] = [
    {
        runner_id: "01900000-0000-7000-8000-0000000005a1",
        name: "laptop",
        agent_user_id: "a-builder",
        agent_name: "Builder",
        labels: { os: "macos", arch: "arm64", team: "infra" },
        agent_info: { name: "claude-code", title: "Claude Code", version: "0.115.1" },
        state: "idle",
        status_reason: null,
        status_changed_at: minutesAgo(30),
    },
    {
        runner_id: "01900000-0000-7000-8000-0000000005a2",
        name: "ci-box-3",
        agent_user_id: "a-reviewer",
        agent_name: "Reviewer",
        labels: { os: "linux", arch: "x86_64" },
        agent_info: { name: "codex", title: "Codex", version: "1.4.0" },
        state: "disconnected",
        status_reason: "agent exited (code 1)",
        status_changed_at: minutesAgo(12),
    },
    {
        runner_id: "01900000-0000-7000-8000-0000000005a3",
        name: "desk",
        agent_user_id: "a-builder",
        agent_name: "Builder",
        labels: { os: "linux", team: "web" },
        agent_info: null,
        state: "working",
        status_reason: null,
        status_changed_at: minutesAgo(5),
    },
]

const appVersions = (version: string, ...names: string[]) =>
    sampleApps
        .filter((app) => names.includes(app.name))
        .map((app) => ({
            app_id: app.app_id,
            version,
            // The first of `sampleDeliveryStatuses`: Pending.
            delivery_status_id: `${app.app_id}-0`,
            delivery_category: "pending" as const,
            delivery_url: null,
            delivered_at: null,
        }))

const releaseStatus = (status_id: string, name: string, category: ReleaseView["stage"], sort_order: number) => ({
    status_id,
    project_id: MOB,
    name,
    category,
    sort_order,
})

export const sampleReleaseStatuses = [
    releaseStatus("planned", "Planned", "planning", 1),
    releaseStatus("code-freeze", "Code freeze", "stabilizing", 1),
    releaseStatus("staging", "Staging", "stabilizing", 2),
    releaseStatus("released", "Released", "released", 1),
    releaseStatus("canceled", "Canceled", "canceled", 1),
]

const statusFields = (status_id: string) => {
    const status = releaseStatusData(sampleReleaseStatuses).find(({ id }) => id === status_id) as ReleaseView["status"]
    return { status_id, stage: status.stage, status }
}

const sampleRelease = (
    release_id: string,
    version: string,
    name: string | null,
    status_id: string,
    target: number | null,
    apps: ReleaseView["apps"] = [],
): ReleaseView => ({
    release_id,
    project_id: MOB,
    version,
    name,
    ...statusFields(status_id),
    target_date: target === null ? null : daysFromToday(target),
    released_on: status_id === "released" && target !== null ? daysFromToday(target) : null,
    apps,
    counted_issues: 0,
    completed_issues: 0,
    created_at: "2026-02-01T10:00:00Z",
    updated_at: "2026-02-01T10:00:00Z",
    deleted_at: null,
})

export const sampleReleaseViews: ReleaseView[] = [
    {
        ...sampleRelease("r1", "3.2", "December", "code-freeze", 2),
        apps: [
            ...appVersions("3.2", "Web", "iOS", "Android"),
            ...appVersions("3.2", "Public API").map((app) => ({
                ...app,
                delivery_status_id: `${app.app_id}-3`,
                delivery_category: "failed" as const,
            })),
        ],
        counted_issues: 7,
        completed_issues: 6,
    },
    sampleRelease("r2", "3.3", null, "planned", 30),
    {
        ...sampleRelease("r4", "3.1", "November", "released", -21, appVersions("3.1", "Web")),
        counted_issues: 14,
        completed_issues: 14,
    },
    sampleRelease("r5", "3.0.1", null, "canceled", null),
    {
        ...sampleRelease("r6", "3.1.2", "Hotfix", "staging", -3, appVersions("3.1.2", "Android")),
        counted_issues: 5,
        completed_issues: 4,
    },
    sampleRelease("r7", "4.0", "Spring", "planned", null, appVersions("4.0", "Web", "Desktop")),
]

const sampleReleaseIssue = (index: number, title: string, status: number, names: string[]) => ({
    issue_id: sampleIssues[index]?.issue_id ?? "",
    issue_key: `MOB-${sampleIssues[index]?.number}`,
    title,
    type: "task" as const,
    status_id: sampleStatuses[status]?.status_id ?? "",
    priority: 2,
    assignee_id: sampleMembers[1]?.user_id ?? null,
    updated_at: "2026-02-03T09:00:00Z",
    app_ids: appVersions("", ...names).map(({ app_id }) => app_id),
})

export const sampleReleaseDetail: ReleaseDetail = {
    release: {
        ...(sampleReleaseViews[0] as ReleaseView),
        release_notes: "You can now work offline.",
    },
    readiness: {
        reasons: [
            {
                kind: "open_issue",
                issue: { issue_id: sampleIssues[1]?.issue_id ?? "", issue_key: "MOB-11", title: "Fix cold start" },
            },
        ],
        is_target_date_past: false,
    },
    epics: [
        {
            epic_id: "e1",
            title: "Offline sync",
            hue: "teal",
            completed_issues: 1,
            counted_issues: 2,
            outside_open_issues: [],
        },
    ],
    issues: [
        sampleReleaseIssue(0, "Update the release checklist", 3, []),
        sampleReleaseIssue(1, "Fix cold start", 2, ["Android", "iOS"]),
    ],
}

export const sampleReleaseActivity: ReleaseActivity[] = [
    {
        activity_id: "01900000-0000-7000-8000-000000000601",
        release_id: "r1",
        actor_id: sampleUser.user_id,
        kind: "release.created",
        data: {},
        created_at: "2026-02-01T10:00:00Z",
    },
    {
        activity_id: "01900000-0000-7000-8000-000000000602",
        release_id: "r1",
        actor_id: sampleUser.user_id,
        kind: "release.issues_added",
        data: { issue_ids: ["i10", "i11"], count: 2 },
        issues: [
            { issue_id: "i10", key: "MOB-10", title: "Update the release checklist", is_trashed: false },
            { issue_id: "i11", key: "MOB-11", title: "Fix cold start", is_trashed: false },
        ],
        created_at: "2026-02-02T10:00:00Z",
    },
    {
        activity_id: "01900000-0000-7000-8000-000000000603",
        release_id: "r1",
        actor_id: sampleUser.user_id,
        kind: "release.issues_removed",
        data: { issue_ids: ["i12"], count: 1, to: "r2" },
        issues: [{ issue_id: "i12", key: "MOB-12", title: "Retry backoff after reconnect", is_trashed: false }],
        created_at: "2026-02-03T10:00:00Z",
    },
]

const appIds = (...names: string[]) => appVersions("", ...names).map(({ app_id }) => app_id)

/** The sample issues spread over releases and apps; some have two apps and some have neither. */
export const sampleReleasedIssues: IssueData[] = sampleIssues.map((issue, index) => ({
    ...issue,
    release_id: [null, "r1", "r2", "r4"][index % 4] ?? null,
    app_ids: [appIds("Web"), appIds("Web", "iOS"), appIds(), appIds("Android")][index % 4] ?? [],
}))

const MINUTES_PER_DAY = 1440
const eventsOf = (label: string) =>
    WEBHOOK_EVENT_GROUPS.find((eventGroup) => eventGroup.label === label)?.events.map(({ name }) => name) ?? []

const webhook = (index: number, fields: Partial<Webhook>): Webhook => ({
    webhook_id: `01900000-0000-7000-8000-0000000007a${index}`,
    name: "Deploy bot",
    url: "https://hooks.acme.dev/denrei",
    events: [...eventsOf("Issues"), "pull_request.merged"],
    project_ids: null,
    is_enabled: true,
    failing_since: null,
    disabled_reason: null,
    ...fields,
})

export const sampleWebhooks = [
    webhook(1, {}),
    webhook(2, {
        name: "Release notes",
        url: "https://notes.acme.dev/hooks/releases",
        events: eventsOf("Releases"),
        project_ids: [MOB],
        is_enabled: false,
    }),
    webhook(3, {
        name: "Data warehouse",
        url: "https://ingest.acme.dev/v2/events",
        events: ["*"],
        failing_since: minutesAgo(180),
    }),
    webhook(4, {
        name: "Old chat relay",
        url: "https://chat-relay.acme.dev/in",
        events: eventsOf("Comments"),
        is_enabled: false,
        failing_since: minutesAgo(4 * MINUTES_PER_DAY),
        disabled_reason: "The last answer was HTTP 410 Gone.",
    }),
] as const

export const sampleLongWebhook = webhook(5, {
    name: "Featherstonehaugh-Wolcott interplanetary logistics status relay for the night shift",
    url: "https://very-long-subdomain-for-the-freight-forwarding-cooperative.example-integrations.acme.dev/hooks/denrei/v3",
    events: WEBHOOK_EVENT_GROUPS.flatMap((eventGroup) => eventGroup.events.map(({ name }) => name)),
    project_ids: [MOB, PAY],
})

const delivery = (
    index: number,
    event: string,
    state: WebhookDelivery["state"],
    attempts: number,
    http_status: number | null,
    error: string | null,
    minutes: number,
): WebhookDelivery => ({
    delivery_id: `01900000-0000-7000-8000-0000000008a${index}`,
    event,
    state,
    attempts,
    http_status,
    error,
    created_at: minutesAgo(minutes),
    last_attempt_at: attempts > 0 ? minutesAgo(minutes - 1) : null,
})

const [deployBot, , dataWarehouse, oldChatRelay] = sampleWebhooks

/** Each webhook's deliveries, newest first, in pages of the deliveries API. */
export const sampleWebhookDeliveries: Record<string, WebhookDelivery[][]> = {
    [deployBot.webhook_id]: [
        [
            delivery(1, "pull_request.merged", "queued", 0, null, null, 1),
            delivery(
                2,
                "issue.assignee_changed",
                "queued",
                2,
                503,
                "The address answered HTTP 503 Service Unavailable.",
                9,
            ),
            delivery(3, "issue.status_changed", "delivered", 1, 200, null, 40),
            delivery(
                4,
                "issue.created",
                "failed",
                7,
                null,
                "The connection timed out after 10 seconds.",
                MINUTES_PER_DAY,
            ),
        ],
        [
            delivery(5, "webhook.test", "delivered", 1, 204, null, 2 * MINUTES_PER_DAY),
            delivery(6, "issue.priority_changed", "delivered", 1, 204, null, 3 * MINUTES_PER_DAY),
        ],
    ],
    [dataWarehouse.webhook_id]: [
        [
            delivery(
                7,
                "issue.status_changed",
                "queued",
                3,
                500,
                "The address answered HTTP 500 Internal Server Error.",
                12,
            ),
            delivery(
                8,
                "comment.created",
                "queued",
                4,
                500,
                "The address answered HTTP 500 Internal Server Error.",
                50,
            ),
            delivery(9, "issue.created", "delivered", 1, 200, null, 240),
        ],
    ],
    [oldChatRelay.webhook_id]: [
        [
            delivery(
                10,
                "comment.created",
                "failed",
                7,
                410,
                "The address answered HTTP 410 Gone.",
                2 * MINUTES_PER_DAY,
            ),
            delivery(
                11,
                "comment.edited",
                "failed",
                7,
                410,
                "The address answered HTTP 410 Gone.",
                3 * MINUTES_PER_DAY,
            ),
            delivery(12, "comment.created", "delivered", 1, 200, null, 4 * MINUTES_PER_DAY),
        ],
    ],
}

export const sampleDeliveryBody = (event: string, created_at: string) =>
    JSON.stringify({
        id: "01900000-0000-7000-8000-0000000009a1",
        event,
        created_at,
        workspace: { id: "01900000-0000-7000-8000-000000000001", slug: "acme" },
        project: { id: MOB, key: "MOB" },
        actor: { id: GRACE, name: "Grace Hopper", kind: "human" },
        ...(event === "issue.assignee_changed" && {
            change: { field: "assignee", from: null, to: { id: GRACE, name: "Grace Hopper" } },
        }),
        issue: {
            key: "MOB-142",
            title: "Offline mode drops queued edits",
            url: "https://denrei.dev/acme/issue/MOB-142",
        },
    })
