import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ReleasesList } from "./ReleasesList"
import { inProgressRelease, LONG_TEXT, sampleReleases } from "./releases-sample"

const meta = preview.meta({
    title: "Blocks/Releases/Releases list",
    component: ReleasesList,
    args: { releases: sampleReleases, onRetry: fn() },
    parameters: { bare: true },
})

export const Default = meta.story({})
export const Empty = meta.story({ args: { releases: [] } })
export const Loading = meta.story({ args: { releases: [], isLoading: true } })
export const ErrorState = meta.story({ name: "Error", args: { releases: [], error: "Request failed (500)" } })
export const LongContent = meta.story({
    args: {
        releases: [{ ...inProgressRelease, version: "2026.12.20-rc.12", name: LONG_TEXT }, ...sampleReleases.slice(1)],
    },
})
export const Dark = meta.story({ globals: { theme: "dark" } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
