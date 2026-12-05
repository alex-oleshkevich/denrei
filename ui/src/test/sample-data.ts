import type { AppConfig, CurrentUser, WorkspaceMembership } from "@/auth/queries"
import type { ProjectData } from "@/features/projects"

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
