import { fn } from "storybook/test"
import { forgetInstallPrompt } from "@/pwa/install"
import preview from "../../.storybook/preview"
import { Sidebar, WorkspaceNav } from "./Sidebar"
import { NavLink } from "./sidebar-nav"

const meta = preview.meta({
    component: Sidebar,
    title: "Blocks/Shell/Sidebar",
    args: {
        workspace: { name: "Acme Studio", slug: "acme" },
        workspaces: [
            { name: "Acme Studio", slug: "acme" },
            { name: "Globex", slug: "globex" },
        ],
        user: { user_id: "user-alex", name: "Alex Rivera" },
        onSignOut: fn(),
        onCollapse: fn(),
        children: <WorkspaceNav workspace="acme" />,
    },
    parameters: { bare: true },
    decorators: [
        (Story) => (
            <div className="flex h-[600px] bg-frame">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const SettingsLink = meta.story({})

export const ThemeToggle = meta.story({})

export const NoSignOut = meta.story({ name: "None mode (no sign out)", args: { onSignOut: undefined } })

export const CollapseButton = meta.story({})

export const LongNames = meta.story({
    args: {
        workspace: { name: "A workspace with a name far longer than the sidebar can hold", slug: "long" },
        user: { user_id: "user-alexandria", name: "Alexandria Montgomery-Featherstonehaugh" },
    },
})

/** The browser offers to install the workspace, so its menu has "Install as app". */
export const InstallableWorkspace = meta.story({
    beforeEach: () => {
        window.dispatchEvent(new Event("beforeinstallprompt"))
        return forgetInstallPrompt
    },
})

export const LongWorkspaceMenu = meta.story({
    args: {
        workspace: { name: "A workspace with a name far longer than the sidebar can hold", slug: "long" },
        workspaces: [{ name: "A workspace with a name far longer than the sidebar can hold", slug: "long" }],
    },
})

export const PerfUserMenuOpen = meta.story({
    tags: ["perf", "!dev"],
})

export const PerfThemeToggle = meta.story({
    tags: ["perf", "!dev"],
})

export const NavLinkFollowsTheRoute = meta.story({
    args: {
        children: (
            <>
                <NavLink to="/">Home</NavLink>
                <NavLink to="/$workspace/sessions" params={{ workspace: "acme" }}>
                    Sessions
                </NavLink>
            </>
        ),
    },
})
