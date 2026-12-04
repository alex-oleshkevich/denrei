import { expect, fn, within } from "storybook/test"
import preview from "../../.storybook/preview"
import { Sidebar } from "./Sidebar"

/** The workspace navigation column: workspace menu, primary links, user menu and footer actions. */
const meta = preview.meta({
    component: Sidebar,
    args: {
        workspace: { name: "Acme Studio", slug: "acme" },
        workspaces: [
            { name: "Acme Studio", slug: "acme" },
            { name: "Globex", slug: "globex" },
        ],
        user: { name: "Alex Rivera" },
        onSignOut: fn(),
        onCollapse: fn(),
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
        for (const item of ["Inbox", "My issues", "Views"]) {
            await expect(await canvas.findByRole("link", { name: item })).toBeVisible()
        }
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const SettingsLink = meta.story({
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("link", { name: "Settings" })).toBeVisible()
    },
})

/** The user menu's theme item switches the app theme. */
export const ThemeToggle = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: /Alex/ }))
        await userEvent.click(await within(document.body).findByRole("menuitem", { name: "Dark theme" }))
        await expect(document.documentElement).toHaveClass("dark")
    },
})

/** None mode has no session to end: no log out entries. */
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
        user: { name: "Alexandria Montgomery-Featherstonehaugh" },
    },
})
