import { fn } from "storybook/test"
import { sampleApps } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { ReleaseAppsField } from "./ReleaseAppsField"
import { LONG_TEXT } from "./releases-sample"

const apps = sampleApps.map(({ app_id, name }, index) => ({ app_id, name, isIncluded: index < 2, version: "3.4" }))

const meta = preview.meta({
    title: "Blocks/Releases/Release apps field",
    component: ReleaseAppsField,
    args: { apps, onIncludedChange: fn(), onVersionChange: fn() },
})

export const Default = meta.story({})
export const NoneIncluded = meta.story({ args: { apps: apps.map((app) => ({ ...app, isIncluded: false })) } })
export const Refused = meta.story({ args: { error: "Each app must belong to this project and appear only once." } })
export const LongContent = meta.story({
    args: {
        apps: [{ app_id: "long", name: LONG_TEXT, isIncluded: true, version: "2026.12.20-rc.12+build.4471" }],
    },
})
export const Dark = meta.story({ globals: { theme: "dark" } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
