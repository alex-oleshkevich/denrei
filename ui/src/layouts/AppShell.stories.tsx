import { EmptyState, Toolbar } from "@denrei/kit/components/app/chrome"
import { OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { Inbox } from "lucide-react"
import { expect, waitFor, within } from "storybook/test"
import { sampleUser } from "@/test/sample-data"
import { AppAt, settled } from "@/test/screen-story"
import preview from "../../.storybook/preview"
import { AppFrame, AppShell } from "./AppShell"
import { PanelLayout, ShellHeader } from "./PanelLayout"
import { WorkspaceNav } from "./Sidebar"

const body = (
    <PanelLayout>
        <ShellHeader crumbs={[{ label: "Inbox" }]} />
        <EmptyState
            icon={<Inbox />}
            title="Nothing here yet"
            description="Page content renders inside the inset panel."
        />
    </PanelLayout>
)

const meta = preview.meta({
    component: AppShell,
    title: "Blocks/Shell/App shell",
    args: {
        workspace: { name: "Acme Studio", slug: "acme" },
        workspaces: [
            { name: "Acme Studio", slug: "acme" },
            { name: "Globex", slug: "globex" },
        ],
        user: { user_id: "user-alex", name: "Alex Rivera" },
        onSignOut: () => {},
        sidebarNav: <WorkspaceNav workspace="acme" />,
        children: body,
    },
    parameters: { bare: true, docs: { story: { inline: false, iframeHeight: "600px" } } },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const WithToolbar = meta.story({
    args: {
        children: (
            <PanelLayout>
                <ShellHeader crumbs={[{ label: "Issues" }]} toolbar={<Toolbar left="Tabs" right="Filters" />} />
                <EmptyState
                    icon={<Inbox />}
                    title="Nothing here yet"
                    description="Page content renders inside the inset panel."
                />
            </PanelLayout>
        ),
    },
})

export const Collapsed = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Collapse sidebar" }))
        await waitFor(() => expect(canvas.getByRole("button", { name: "Expand sidebar" })).toBeVisible())
    },
})

export const Frame = meta.story({
    render: () => (
        <AppFrame
            drawerSidebar={<nav aria-label="Demo drawer">Navigation</nav>}
            sidebar={
                <nav aria-label="Demo" className="w-[228px] shrink-0 p-3 text-fg-secondary text-ui">
                    Navigation
                </nav>
            }
        >
            {body}
        </AppFrame>
    ),
})

export const Mobile = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Open sidebar" }))
        const drawer = await within(document.body).findByRole("dialog", { name: "Navigation" })
        await waitFor(() => expect(within(drawer).getByRole("link", { name: "Inbox" })).toBeVisible())
    },
})

export const PerfDrawerOpen = meta.story({
    tags: ["perf", "!dev"],
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async ({ canvas, userEvent }) => {
        const open = await canvas.findByRole("button", { name: "Open sidebar" })
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                await userEvent.keyboard("{Escape}")
                await waitFor(() => expect(within(document.body).queryByRole("dialog")).toBeNull())
            },
            run: () => press(open),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})

export const SettingsDrawerHasNoWorkspaceSwitcher = meta.story({
    render: () => <AppAt to="/$workspace/settings" params={{ workspace: "acme" }} user={sampleUser} />,
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async ({ canvas, canvasElement, userEvent }) => {
        await settled({ canvasElement })
        await userEvent.click(await canvas.findByRole("button", { name: "Open sidebar" }))
        const drawer = await within(document.body).findByRole("dialog", { name: "Navigation" })
        await waitFor(() => expect(within(drawer).getByRole("link", { name: "Back to app" })).toBeVisible())
        await expect(within(drawer).queryByRole("button", { name: /Acme Studio/ })).toBeNull()
    },
})

export const SettingsHasNoWorkspaceSwitcher = meta.story({
    render: () => <AppAt to="/$workspace" params={{ workspace: "acme" }} user={sampleUser} />,
    play: async ({ canvas, canvasElement, userEvent }) => {
        await settled({ canvasElement })
        await waitFor(() => expect(canvas.getByRole("button", { name: /Acme Studio/ })).toBeVisible())

        await userEvent.click(await canvas.findByRole("link", { name: "Settings" }))
        await canvas.findByRole("link", { name: "Back to app" })

        await expect(canvas.queryByRole("button", { name: /Acme Studio/ })).toBeNull()
    },
})
