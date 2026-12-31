import { MANAGER_ROLES } from "@/lib/roles"
import type { Command, CommandRun, CommandRunContext } from "./registry"

type WorkspaceRoute =
    | "/$workspace/"
    | "/$workspace/sessions"
    | "/$workspace/assistant"
    | "/$workspace/loops"
    | "/$workspace/plans"
    | "/$workspace/mockups"
    | "/$workspace/wiki"
    | "/$workspace/connect"
    | "/$workspace/settings/workspace"
    | "/$workspace/settings/members"
    | "/$workspace/settings/agents"
    | "/$workspace/settings/mcp-servers"
    | "/$workspace/settings/secret-providers"
    | "/$workspace/settings/webhooks"

type ProjectSection = "overview" | "issues" | "epics" | "releases" | "environments" | "pages" | "sessions"

export const hasWorkspace = (ctx: CommandRunContext) => ctx.workspace !== undefined
export const canManageWorkspace = ({ shell, workspace }: CommandRunContext) =>
    MANAGER_ROLES.includes(shell?.workspaces.find((candidate) => candidate.slug === workspace)?.role ?? "")
const hasProject = (ctx: CommandRunContext) => ctx.projectKey !== undefined

const goTo =
    (to: WorkspaceRoute) =>
    ({ navigate, workspace }: CommandRun) =>
        navigate({ to, params: { workspace } })

const goToProject =
    (section: ProjectSection) =>
    ({ navigate, workspace, projectKey }: CommandRun) =>
        navigate({ to: "/$workspace/projects/$key/$section", params: { workspace, key: projectKey, section } })

export const navigationCommands: readonly Command[] = [
    {
        id: "go-home",
        title: "Go to Overview",
        section: "Navigation",
        hotkey: ["G", "H"],
        keywords: ["inbox", "home", "dashboard", "notifications"],
        scope: "global",
        when: hasWorkspace,
        run: goTo("/$workspace/"),
    },
    {
        id: "go-sessions",
        title: "Go to Sessions",
        section: "Navigation",
        hotkey: ["G", "E"],
        keywords: ["agents", "chats"],
        scope: "global",
        when: hasWorkspace,
        run: goTo("/$workspace/sessions"),
    },
    {
        id: "go-assistant",
        title: "Go to Assistant",
        section: "Navigation",
        keywords: ["agents", "chat", "ask"],
        scope: "global",
        when: hasWorkspace,
        run: goTo("/$workspace/assistant"),
    },
    {
        id: "go-loops",
        title: "Go to Loops",
        section: "Navigation",
        hotkey: ["G", "O"],
        keywords: ["schedule", "recurring"],
        scope: "global",
        when: hasWorkspace,
        run: goTo("/$workspace/loops"),
    },
    {
        id: "go-plans",
        title: "Go to Plans",
        section: "Navigation",
        keywords: ["features", "epics", "drafts"],
        scope: "global",
        when: hasWorkspace,
        run: goTo("/$workspace/plans"),
    },
    {
        id: "go-mockups",
        title: "Go to Mockups",
        section: "Navigation",
        keywords: ["screens", "designs"],
        scope: "global",
        when: hasWorkspace,
        run: goTo("/$workspace/mockups"),
    },
    {
        id: "go-wiki",
        title: "Go to wiki",
        section: "Navigation",
        hotkey: ["G", "W"],
        keywords: ["docs"],
        scope: "global",
        when: hasWorkspace,
        run: goTo("/$workspace/wiki"),
    },
    {
        id: "go-connect",
        title: "Go to Connect an agent",
        section: "Navigation",
        hotkey: ["G", "C"],
        keywords: ["mcp", "setup", "agent"],
        scope: "global",
        when: hasWorkspace,
        run: goTo("/$workspace/connect"),
    },
    {
        id: "go-project-issues",
        title: "Go to issues",
        section: "Navigation",
        hotkey: ["G", "L"],
        keywords: ["project"],
        scope: "global",
        when: hasProject,
        run: goToProject("issues"),
    },
    {
        id: "go-project-epics",
        title: "Go to epics",
        section: "Navigation",
        hotkey: ["G", "P"],
        keywords: ["project"],
        scope: "global",
        when: hasProject,
        run: goToProject("epics"),
    },
    {
        id: "go-project-releases",
        title: "Go to Releases",
        section: "Navigation",
        hotkey: ["G", "R"],
        keywords: ["project", "versions"],
        scope: "global",
        when: hasProject,
        run: goToProject("releases"),
    },
    {
        id: "go-project-environments",
        title: "Go to environments",
        section: "Navigation",
        hotkey: ["G", "V"],
        keywords: ["project", "deployments", "previews"],
        scope: "global",
        when: hasProject,
        run: goToProject("environments"),
    },
    {
        id: "go-project-pages",
        title: "Go to pages",
        section: "Navigation",
        hotkey: ["G", "D"],
        keywords: ["project", "docs"],
        scope: "global",
        when: hasProject,
        run: goToProject("pages"),
    },
    {
        id: "go-project-overview",
        title: "Go to project overview",
        section: "Navigation",
        hotkey: ["G", "I"],
        keywords: ["briefing", "summary"],
        scope: "global",
        when: hasProject,
        run: goToProject("overview"),
    },
    {
        id: "go-project-sessions",
        title: "Go to project sessions",
        section: "Navigation",
        hotkey: ["G", "N"],
        keywords: ["agents", "chats"],
        scope: "global",
        when: hasProject,
        run: goToProject("sessions"),
    },
    {
        id: "go-project-apps",
        title: "Go to Apps",
        section: "Navigation",
        hotkey: ["G", "A"],
        keywords: ["project", "versions"],
        scope: "global",
        when: hasProject,
        run: ({ navigate, workspace, projectKey }) =>
            navigate({ to: "/$workspace/settings/projects/$key/apps", params: { workspace, key: projectKey } }),
    },
    {
        id: "go-settings",
        title: "Go to workspace settings",
        section: "Navigation",
        hotkey: ["G", "S"],
        keywords: ["preferences"],
        scope: "global",
        when: hasWorkspace,
        run: goTo("/$workspace/settings/workspace"),
    },
    {
        id: "go-members",
        title: "Go to members",
        section: "Navigation",
        hotkey: ["G", "M"],
        keywords: ["people", "team", "invite"],
        scope: "global",
        when: hasWorkspace,
        run: goTo("/$workspace/settings/members"),
    },
    {
        id: "go-agent-settings",
        title: "Go to agent settings",
        section: "Navigation",
        keywords: ["agents", "assistant", "bots"],
        scope: "global",
        when: canManageWorkspace,
        run: goTo("/$workspace/settings/agents"),
    },
    {
        id: "go-secret-providers",
        title: "Go to secret providers",
        section: "Navigation",
        scope: "global",
        when: canManageWorkspace,
        run: goTo("/$workspace/settings/secret-providers"),
    },
    {
        id: "go-project-secrets",
        title: "Go to project secrets",
        section: "Navigation",
        scope: "global",
        when: (ctx) => canManageWorkspace(ctx) && hasProject(ctx),
        run: ({ navigate, workspace, projectKey }) =>
            navigate({ to: "/$workspace/settings/projects/$key/secrets", params: { workspace, key: projectKey } }),
    },
    {
        id: "go-mcp-servers",
        title: "Go to MCP servers",
        section: "Navigation",
        hotkey: ["G", "T"],
        keywords: ["tools", "integrations"],
        scope: "global",
        when: hasWorkspace,
        run: goTo("/$workspace/settings/mcp-servers"),
    },
    {
        id: "go-webhooks",
        title: "Go to webhooks",
        section: "Navigation",
        keywords: ["integrations", "events"],
        scope: "global",
        when: canManageWorkspace,
        run: goTo("/$workspace/settings/webhooks"),
    },
]
