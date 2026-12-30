import { fn } from "storybook/test"
import { sampleApps } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { AppsSection } from "./AppsSection"

const LONG_NAME = "Customer portal for enterprise accounts with single sign-on, audit exports and billing pages"

/** Project settings → Apps: each app of the project with its live version. */
const meta = preview.meta({
    title: "Blocks/Apps/Apps",
    component: AppsSection,
    args: {
        apps: sampleApps,
        onRetry: fn(),
        onNew: fn(),
        onRename: fn(),
        onSetVersion: fn(),
        onOpenDeliveryStatuses: fn(),
        // biome-ignore lint/a11y/useAnchorContent: the block renders the anchor's text
        linkTo: (app) => <a href={`#${app.app_id}`} />,
    },
    decorators: [
        (Story) => (
            <div className="max-w-3xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const Empty = meta.story({ args: { apps: [] } })

export const Loading = meta.story({ args: { apps: [], isLoading: true } })

export const ErrorState = meta.story({ name: "Error", args: { apps: [], error: "Request failed (500)" } })

export const LongContent = meta.story({
    args: {
        apps: [
            {
                app_id: "01900000-0000-7000-8000-000000000499",
                name: LONG_NAME,
                live_version: "2026.12.1-release-candidate-with-a-very-long-build-suffix",
                live_released_on: "2026-12-10",
            },
            ...sampleApps,
        ],
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
