import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ReleaseHeader } from "./ReleaseHeader"
import { LONG_NAME, releaseCanceled, releaseInProgress, releasePlanned, releaseReleased } from "./releases-sample"

const meta = preview.meta({
    title: "Blocks/Releases/Release header",
    component: ReleaseHeader,
    args: { release: releaseInProgress, onRetry: fn() },
})

export const Default = meta.story({})
export const VersionOnly = meta.story({ args: { release: releasePlanned } })
export const Released = meta.story({ args: { release: releaseReleased } })
export const Canceled = meta.story({ args: { release: releaseCanceled } })
export const Empty = meta.story({ args: { release: null } })
export const Loading = meta.story({ args: { release: null, isLoading: true } })
export const ErrorState = meta.story({ args: { release: null, error: "Request failed (500)" } })
export const LongContent = meta.story({
    args: { release: { ...releaseInProgress, version: "2026.12.20-rc.12", name: LONG_NAME } },
})
export const Narrow = meta.story({
    decorators: [
        (Story) => (
            <div className="@container/panel w-[375px]">
                <Story />
            </div>
        ),
    ],
})
export const Dark = meta.story({ globals: { theme: "dark" } })
