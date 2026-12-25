import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { type AppVersionData, AppVersionHistory } from "./AppVersionHistory"

const maya = { name: "Maya Chen", hue: "blue" } as const
const deployBot = { name: "Deploy bot", hue: "teal", agent: true } as const

const sampleVersions: AppVersionData[] = [
    {
        app_version_id: "01900000-0000-7000-8000-000000000501",
        version: "3.2.0",
        released_on: "2026-12-03",
        release: "3.2 · December",
        actor: deployBot,
    },
    {
        app_version_id: "01900000-0000-7000-8000-000000000502",
        version: "3.1.4",
        released_on: "2026-11-26",
        release: "3.1.4",
        actor: deployBot,
    },
    {
        app_version_id: "01900000-0000-7000-8000-000000000503",
        version: "3.1.3",
        released_on: "2026-11-26",
        release: null,
        actor: maya,
    },
    {
        app_version_id: "01900000-0000-7000-8000-000000000504",
        version: "3.1.0",
        released_on: "2026-10-29",
        release: "3.1 · October",
        actor: maya,
    },
]

const MANY_VERSIONS_COUNT = 100

const manyVersions: AppVersionData[] = Array.from({ length: MANY_VERSIONS_COUNT }, (_, index) => ({
    app_version_id: `01900000-0000-7000-8000-${String(index).padStart(12, "0")}`,
    version: `3.${MANY_VERSIONS_COUNT - index}.0`,
    released_on: "2026-11-26",
    release: index % 3 === 0 ? `3.${MANY_VERSIONS_COUNT - index} · Release` : null,
    actor: index % 2 === 0 ? deployBot : maya,
}))

/** One app's versions, newest first; the first row is the live version. */
const meta = preview.meta({
    title: "Blocks/Apps/Version history",
    component: AppVersionHistory,
    args: {
        name: "Web",
        versions: sampleVersions,
        onRetry: fn(),
        onRename: fn(),
        onSetVersion: fn(),
        onOpenDeliveryStatuses: fn(),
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

export const Empty = meta.story({ args: { versions: [] } })

export const Loading = meta.story({ args: { versions: [], isLoading: true } })

export const ErrorState = meta.story({ name: "Error", args: { versions: [], error: "Request failed (500)" } })

export const LongContent = meta.story({
    args: {
        name: "Customer portal for enterprise accounts with single sign-on, audit exports and billing pages",
        versions: [
            {
                app_version_id: "01900000-0000-7000-8000-000000000599",
                version: "2026.12.1-release-candidate-with-a-very-long-build-suffix-that-keeps-going",
                released_on: "2026-12-10",
                release: "2026.12.1 · Winter launch of the customer portal with single sign-on and audit exports",
                actor: { name: "Alexandria Montgomery-Featherstonehaugh", hue: "purple" },
            },
            ...sampleVersions,
        ],
    },
})

export const ManyVersions = meta.story({ args: { versions: manyVersions } })

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
