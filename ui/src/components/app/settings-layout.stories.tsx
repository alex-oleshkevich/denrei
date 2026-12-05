import preview from "../../../.storybook/preview"
import { SettingsTitle } from "./settings-layout"

const meta = preview.meta({
    component: SettingsTitle,
    title: "Components/Layout/Settings layout",
    args: { title: "Profile", description: "Your name, email and password will be edited here." },
})

export const Default = meta.story()

export const WithoutDescription = meta.story({ args: { description: undefined } })
