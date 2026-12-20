import preview from "../../../.storybook/preview"
import { ReleaseApps } from "./ReleaseApps"
import { LONG_TEXT } from "./releases-sample"

const apps = [
    { app_id: "android", name: "Android", version: "3.2", live_version: "3.1" },
    { app_id: "ios", name: "iOS", version: "3.2.1", live_version: "3.1.4" },
    { app_id: "web", name: "Web", version: "2026.12.2", live_version: null },
]

const meta = preview.meta({
    title: "Blocks/Releases/Release apps",
    component: ReleaseApps,
    args: { apps },
})

export const Default = meta.story({})
export const Empty = meta.story({ args: { apps: [] } })
export const LongContent = meta.story({
    args: {
        apps: [
            ...apps,
            {
                app_id: "long",
                name: LONG_TEXT,
                version: "2026.12.20-rc.12+build.4471",
                live_version: "2026.11.30-rc.3",
            },
        ],
    },
})
export const Dark = meta.story({ globals: { theme: "dark" } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
