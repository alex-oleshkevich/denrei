import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { type AppVersionData, AppVersionHistory } from "./AppVersionHistory"

const maya = { name: "Maya Chen", hue: "blue" } as const
const deploy = { name: "Deploy bot", hue: "teal", agent: true } as const

const version = (
    index: number,
    versionText: string,
    released_on: string,
    release: string | null,
    actor: AppVersionData["actor"],
): AppVersionData => ({
    app_version_id: `01900000-0000-7000-8000-00000000${String(index).padStart(4, "0")}`,
    version: versionText,
    released_on,
    created_at: `${released_on}T12:00:00Z`,
    release,
    actor,
})

const sampleVersions: AppVersionData[] = [
    version(1, "3.2.0", "2026-12-03", "3.2 · December", deploy),
    version(2, "3.1.4", "2026-11-26", "3.1.4", deploy),
    version(3, "3.1.3", "2026-11-26", null, maya),
    version(4, "3.1.0", "2026-10-29", "3.1 · October", maya),
]

/** The versions an app has had, newest first. The first row is the live version. */
const meta = preview.meta({
    title: "Blocks/Apps/Version history",
    component: AppVersionHistory,
    parameters: { layout: "padded" },
    args: { versions: sampleVersions, onSetVersion: fn() },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

/** Rows given out of order still show newest first; on the same day the later record wins. */
export const Unsorted = meta.story({ args: { versions: [...sampleVersions].reverse() } })

export const Empty = meta.story({ args: { versions: [] } })

export const Loading = meta.story({ args: { isLoading: true, versions: [] } })

export const ErrorState = meta.story({
    name: "Error",
    args: { versions: [], error: "Could not load the version history. Reload the page to try again." },
})

export const LongContent = meta.story({
    args: {
        versions: [
            version(
                1,
                "2026.12.1-release-candidate-with-a-very-long-build-suffix-that-keeps-going",
                "2026-12-03",
                "Winter launch of the customer portal with single sign-on, audit exports and the new billing pages",
                { name: "Alexandria Montgomery-Featherstonehaugh", hue: "purple" },
            ),
            ...sampleVersions.slice(1),
        ],
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
