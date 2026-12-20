import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ReleasesList } from "./ReleasesList"
import { LONG_NAME, releaseInProgress, sampleReleases } from "./releases-sample"

const meta = preview.meta({
    title: "Blocks/Releases/Releases list",
    component: ReleasesList,
    args: { releases: sampleReleases, onRetry: fn() },
    decorators: [
        (Story) => (
            <div className="@container/panel flex h-[520px] w-full flex-col">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})
export const Empty = meta.story({ args: { releases: [] } })
export const Loading = meta.story({ args: { releases: [], isLoading: true } })
export const ErrorState = meta.story({ args: { releases: [], error: "Request failed (500)" } })
export const LongContent = meta.story({
    args: {
        releases: [{ ...releaseInProgress, version: "2026.12.20-rc.12", name: LONG_NAME }, ...sampleReleases.slice(1)],
    },
})
export const Narrow = meta.story({
    decorators: [
        (Story) => (
            <div className="@container/panel flex h-[520px] w-[375px] flex-col">
                <Story />
            </div>
        ),
    ],
})
export const Dark = meta.story({ globals: { theme: "dark" } })
