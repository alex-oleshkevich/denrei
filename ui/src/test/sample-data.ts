// Story-only sample data: what the server's /api/me and /api/config answer, so page stories seed the query cache
// instead of mocking the network. Only story files import this module.
import type { AppConfig, CurrentUser, WorkspaceMembership } from "@/auth/queries"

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

/** A signed-in account that has not created a workspace yet. */
export const sampleUserWithoutWorkspace: CurrentUser = { ...sampleUser, workspaces: [] }

/** The /api/config answer of each auth mode. */
export const sampleConfigs: Record<AppConfig["auth_mode"], AppConfig> = {
    none: { auth_mode: "none", signup_open: false, clerk_publishable_key: null },
    password: { auth_mode: "password", signup_open: true, clerk_publishable_key: null },
    clerk: { auth_mode: "clerk", signup_open: true, clerk_publishable_key: "pk_test_storybook" },
}
