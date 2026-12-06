import type { AppConfig, CurrentUser, WorkspaceMembership } from "@/auth/queries"
import type { IssueData, StatusData } from "@/features/issues"
import type { ProjectData } from "@/features/projects"
import type { WorkspaceMemberData } from "@/features/settings"

export const sampleWorkspaces: WorkspaceMembership[] = [
    { workspace_id: "01900000-0000-7000-8000-000000000001", name: "Acme Studio", slug: "acme", role: "owner" },
    { workspace_id: "01900000-0000-7000-8000-000000000002", name: "Globex", slug: "globex", role: "member" },
]

export const sampleUser: CurrentUser = {
    user_id: "01900000-0000-7000-8000-0000000000a1",
    name: "Sample User",
    email: "sample.user@example.com",
    workspaces: sampleWorkspaces,
}

export const sampleUserWithoutWorkspace: CurrentUser = { ...sampleUser, workspaces: [] }

export const sampleConfigs: Record<AppConfig["auth_mode"], AppConfig> = {
    none: { auth_mode: "none", signup_open: false, clerk_publishable_key: null },
    password: { auth_mode: "password", signup_open: true, clerk_publishable_key: null },
    clerk: { auth_mode: "clerk", signup_open: true, clerk_publishable_key: "pk_test_storybook" },
}

export const sampleProjects: ProjectData[] = [
    { project_id: "01900000-0000-7000-8000-0000000000b1", key: "API", name: "API", hue: "teal" },
    { project_id: "01900000-0000-7000-8000-0000000000b2", key: "MOB", name: "Mobile app", hue: "purple" },
    { project_id: "01900000-0000-7000-8000-0000000000b3", key: "PAY", name: "Payments", hue: "blue" },
]

const MOB = "01900000-0000-7000-8000-0000000000b2"

const STATUS_SEED: [string, StatusData["category"]][] = [
    ["Backlog", "backlog"],
    ["Todo", "unstarted"],
    ["In Progress", "started"],
    ["Done", "completed"],
    ["Canceled", "canceled"],
    ["Duplicate", "duplicate"],
]

export const sampleStatuses: StatusData[] = STATUS_SEED.map(([name, category], index) => ({
    status_id: `01900000-0000-7000-8000-0000000001${index}0`,
    project_id: MOB,
    name,
    category,
    sort_order: 1,
}))

export const sampleMembers: WorkspaceMemberData[] = [
    {
        user_id: sampleUser.user_id,
        name: "Sample User",
        email: sampleUser.email,
        role: "owner",
        status: "active",
        joined_at: "2026-01-01T00:00:00Z",
    },
    {
        user_id: "01900000-0000-7000-8000-0000000000a2",
        name: "Grace Hopper",
        email: "grace@example.com",
        role: "member",
        status: "active",
        joined_at: "2026-01-02T00:00:00Z",
    },
    {
        user_id: "01900000-0000-7000-8000-0000000000a3",
        name: "Alan Turing",
        email: "alan@example.com",
        role: "member",
        status: "active",
        joined_at: "2026-01-03T00:00:00Z",
    },
]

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
        reporter_id: sampleUser.user_id,
        created_at: "2026-02-01T10:00:00Z",
        updated_at: `2026-02-0${(index % 8) + 1}T10:00:00Z`,
        deleted_at: null,
    }))
}

export const sampleIssues = sampleIssuesFor(12)
export const sampleIssue = sampleIssues[0] as IssueData
