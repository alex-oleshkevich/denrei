import { INTERACTION_BUDGET_MS, OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { expect, fn, userEvent, waitFor, within } from "storybook/test"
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

export const Default = meta.story({
    play: async ({ canvas }) => {
        for (const item of ["Inbox", "Sessions", "Wiki"]) {
            await waitFor(() => expect(canvas.getByRole("link", { name: item })).toBeVisible())
        }
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const SettingsLink = meta.story({
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("link", { name: "Settings" })).toBeVisible())
    },
})

export const ThemeToggle = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: /Alex/ }))
        await userEvent.click(await within(document.body).findByRole("menuitem", { name: "Dark theme" }))
        await expect(document.documentElement).toHaveClass("dark")
    },
})

export const NoSignOut = meta.story({ name: "None mode (no sign out)", args: { onSignOut: undefined } })

export const CollapseButton = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Collapse sidebar" }))
        await expect(args.onCollapse).toHaveBeenCalled()
    },
})

export const LongNames = meta.story({
    args: {
        workspace: { name: "A workspace with a name far longer than the sidebar can hold", slug: "long" },
        user: { user_id: "user-alexandria", name: "Alexandria Montgomery-Featherstonehaugh" },
    },
})

export const LongWorkspaceMenu = meta.story({
    args: {
        workspace: { name: "A workspace with a name far longer than the sidebar can hold", slug: "long" },
        workspaces: [{ name: "A workspace with a name far longer than the sidebar can hold", slug: "long" }],
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: /A workspace/ }))
        const menu = await within(document.body).findByRole("menu")
        await waitFor(() => expect(menu.getBoundingClientRect().width).toBe(312))
    },
})

const menuGone = () => waitFor(() => expect(within(document.body).queryByRole("menu")).toBeNull())

export const PerfUserMenuOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const userMenu = await canvas.findByRole("button", { name: /Alex/ })
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                await userEvent.keyboard("{Escape}")
                await menuGone()
            },
            run: () => press(userMenu),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})

export const PerfThemeToggle = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const userMenu = await canvas.findByRole("button", { name: /Alex/ })
        let themeItem: HTMLElement
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                await menuGone()
                press(userMenu)
                themeItem = await within(document.body).findByRole("menuitem", { name: /theme/ })
                await waitFor(() => expect(themeItem).not.toHaveStyle({ pointerEvents: "none" }))
            },
            run: () => press(themeItem),
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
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
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page")
        await expect(canvas.getByRole("link", { name: "Sessions" })).not.toHaveAttribute("aria-current")
    },
})
