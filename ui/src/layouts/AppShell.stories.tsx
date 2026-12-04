import { Inbox } from "lucide-react"
import { expect } from "storybook/test"
import { EmptyState, ViewHeader } from "@/components/app/chrome"
import preview from "../../.storybook/preview"
import { AppFrame, AppShell } from "./AppShell"

const body = (
    <>
        <ViewHeader title="Inbox" />
        <EmptyState icon={<Inbox />} title="Page content renders inside the inset panel." />
    </>
)

/** Workspace shell: collapsible sidebar plus the inset `bg-panel` content. */
const meta = preview.meta({
    component: AppShell,
    args: {
        workspace: { name: "Acme Studio", slug: "acme" },
        workspaces: [
            { name: "Acme Studio", slug: "acme" },
            { name: "Globex", slug: "globex" },
        ],
        user: { name: "Alex Rivera" },
        onSignOut: () => {},
        children: body,
    },
    parameters: { docs: { story: { inline: false, iframeHeight: 600 } } },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

/** The collapse button swaps the sidebar for a 40px rail with an expand button. */
export const Collapsed = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Collapse sidebar" }))
        await expect(await canvas.findByRole("button", { name: "Expand sidebar" })).toBeVisible()
    },
})

/** The bare window chrome (`AppFrame`) with arbitrary navigation content. */
export const Frame = meta.story({
    render: () => (
        <AppFrame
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
