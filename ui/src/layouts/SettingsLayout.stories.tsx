import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { Link } from "@tanstack/react-router"
import { sampleUser } from "@/test/sample-data"
import { AppAt } from "@/test/screen-story"
import preview from "../../.storybook/preview"
import { AppShell } from "./AppShell"
import { SettingsHeader, SettingsNav, SettingsPage } from "./SettingsLayout"

const page = (
    <>
        <SettingsHeader title="Profile" back={<Link to="/" />} />
        <SettingsPage>
            <SettingsTitle title="Profile" description="Your name, email and password will be edited here." />
        </SettingsPage>
    </>
)

const meta = preview.meta({
    component: AppShell,
    title: "Blocks/Shell/Settings",
    args: {
        workspace: { name: "Acme Studio", slug: "acme" },
        workspaces: [{ name: "Acme Studio", slug: "acme", role: "owner" }],
        user: { user_id: "user-alex", name: "Alex Rivera" },
        panelClassName: "bg-settings-panel",
        sidebarNav: <SettingsNav workspace="acme" canManage projectLinks={() => []} />,
        children: page,
    },
    parameters: { bare: true, docs: { story: { inline: false, iframeHeight: "600px" } } },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const PerfNavClick = meta.story({
    tags: ["perf", "!dev"],
    render: () => <AppAt to="/$workspace/settings/profile" params={{ workspace: "acme" }} user={sampleUser} />,
})
