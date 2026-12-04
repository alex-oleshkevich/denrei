import { SettingsTitle } from "@/components/app/settings-layout"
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
