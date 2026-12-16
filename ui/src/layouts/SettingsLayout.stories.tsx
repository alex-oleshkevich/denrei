import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { sampleUser } from "@/test/sample-data"
import { AppAt } from "@/test/screen-story"
import preview from "../../.storybook/preview"
import { AppShell } from "./AppShell"
import { SettingsNav, SettingsPage } from "./SettingsLayout"

const page = (
    <SettingsPage>
        <SettingsTitle title="Profile" description="Your name, email and password will be edited here." />
    </SettingsPage>
)

const meta = preview.meta({
    component: AppShell,
    title: "Blocks/Shell/Settings",
    args: {
        workspace: { name: "Acme Studio", slug: "acme" },
        workspaces: [{ name: "Acme Studio", slug: "acme" }],
        user: { user_id: "user-alex", name: "Alex Rivera" },
        panelClassName: "bg-settings-panel",
        sidebarNav: <SettingsNav workspace="acme" projectLinks={() => []} />,
        children: page,
    },
    parameters: { bare: true, docs: { story: { inline: false, iframeHeight: "600px" } } },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const PerfNavClick = meta.story({
    tags: ["perf", "!dev"],
    render: () => <AppAt to="/$workspace/settings/profile" params={{ workspace: "acme" }} user={sampleUser} />,
})
