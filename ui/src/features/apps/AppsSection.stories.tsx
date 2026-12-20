import { fn } from "storybook/test"
import { sampleApps } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { type AppData, AppsSection } from "./AppsSection"

const app = (index: number, name: string, live_version: string | null, live_released_on: string | null): AppData => ({
    app_id: `01900000-0000-7000-8000-00000000${String(index).padStart(4, "0")}`,
    name,
    live_version,
    live_released_on,
})

/** Project settings → Apps: each app of the project with its live version. */
const meta = preview.meta({
    title: "Blocks/Apps/Apps",
    component: AppsSection,
    parameters: { layout: "padded" },
    args: {
        apps: sampleApps,
        onNew: fn(),
        onOpen: fn(),
        onRename: fn(),
        onSetVersion: fn(),
    },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const Empty = meta.story({ args: { apps: [] } })

export const Loading = meta.story({ args: { isLoading: true } })

export const ErrorState = meta.story({
    name: "Error",
    args: { apps: [], error: "Could not load the apps. Reload the page to try again." },
})

export const LongContent = meta.story({
    args: {
        apps: [
            app(
                1,
                "Customer portal for enterprise accounts with single sign-on and audit exports",
                "2026.12.1-release-candidate-with-a-very-long-build-suffix-that-keeps-going",
                "2026-12-10",
            ),
            app(2, "Android", "3.1.2", "2026-11-19"),
            ...sampleApps.slice(3),
        ],
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
