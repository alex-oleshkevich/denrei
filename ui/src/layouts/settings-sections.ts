import { Bot, Building2, Code, Plug, Server, Tag, UserRound, Users, Wrench } from "lucide-react"

export const settingsGroups = [
    {
        label: "Personal",
        items: [
            {
                to: "/$workspace/settings/profile",
                label: "Profile",
                icon: UserRound,
                keywords: ["account", "name", "email", "password"],
                sections: [{ label: "Theme", keywords: ["appearance", "dark", "light", "system"] }],
            },
        ],
    },
    {
        label: "Issues",
        items: [{ to: "/$workspace/settings/labels", label: "Labels", icon: Tag, keywords: ["tags"] }],
    },
    {
        label: "Administration",
        items: [
            {
                to: "/$workspace/settings/workspace",
                label: "Workspace",
                icon: Building2,
                keywords: ["idle", "timeout"],
            },
            {
                to: "/$workspace/settings/members",
                label: "Members",
                icon: Users,
                keywords: ["invite", "people", "roles", "team"],
            },
            { to: "/$workspace/settings/agents", label: "Agents", icon: Bot, keywords: ["bots"] },
            { to: "/$workspace/settings/runners", label: "Runners", icon: Server, keywords: ["machines", "computers"] },
            {
                to: "/$workspace/settings/mcp-servers",
                label: "MCP servers",
                icon: Wrench,
                keywords: ["tools", "integrations", "oauth"],
            },
            {
                to: "/$workspace/settings/api-keys",
                label: "API keys",
                icon: Code,
                keywords: ["connections", "tokens", "oauth", "logins"],
            },
            {
                to: "/$workspace/settings/integrations",
                label: "Integrations",
                icon: Plug,
                keywords: ["github", "git", "pull requests"],
            },
        ],
    },
] as const
