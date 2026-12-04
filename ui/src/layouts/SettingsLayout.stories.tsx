import { expect } from "storybook/test"
import { SettingsTitle } from "@/components/app/settings-layout"
import { INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "@/test/perf"
import { sampleUser } from "@/test/sample-data"
import { AppAt, settled } from "@/test/screen-story"
import preview from "../../.storybook/preview"
import { SettingsLayout, SettingsPage } from "./SettingsLayout"

const page = (
    <SettingsPage>
        <SettingsTitle title="Profile" description="Your name, email and password will be edited here." />
    </SettingsPage>
)

/** Settings shell: its own navigation instead of the app sidebar, on the settings panel surface. */
const meta = preview.meta({
    component: SettingsLayout,
    args: { workspace: "acme", children: page },
    parameters: { bare: true, docs: { story: { inline: false, iframeHeight: 600 } } },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

/** Choosing a settings page shows it within one 120 Hz frame; the real route tree, so the page's chunk loads too. */
export const PerfNavClick = meta.story({
    tags: ["perf", "!dev"],
    render: () => <AppAt to="/$workspace/settings/profile" params={{ workspace: "acme" }} user={sampleUser} />,
    play: async ({ canvas, canvasElement }) => {
        const pages = ["Workspace", "Members", "API tokens", "Profile"]
        await settled({ canvasElement })
        let next = 0
        const p95 = await p95ToFrameReady({
            run: async () => {
                const link = canvas.getByRole("link", { name: pages[next++ % pages.length] })
                press(link)
            },
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
