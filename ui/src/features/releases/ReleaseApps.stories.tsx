import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ReleaseApps } from "./ReleaseApps"
import { sampleAppVersions } from "./releases-sample"

const meta = preview.meta({
    title: "Blocks/Releases/App versions",
    component: ReleaseApps,
    args: { apps: sampleAppVersions, onRetry: fn() },
})

export const Default = meta.story({})
export const Empty = meta.story({ args: { apps: [] } })
export const Loading = meta.story({ args: { apps: [], isLoading: true } })
export const ErrorState = meta.story({ args: { apps: [], error: "Request failed (500)" } })
export const LongContent = meta.story({
    args: {
        apps: [
            {
                app_id: "long",
                name: "regional-checkout-gateway-worker-production",
                version: "2026.12.20-hotfix.14+build.9912",
                live_version: "2026.12.19-stable.8+build.9801",
            },
            ...sampleAppVersions,
        ],
    },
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
