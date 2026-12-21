import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ReleasesList } from "./ReleasesList"
import { inProgressRelease, LONG_TEXT, releasedRelease, sampleReleases } from "./releases-sample"

const sampleActions = [
    { id: "release-ship", label: "Release…", onSelect: fn() },
    { id: "release-copy-link", label: "Copy link", onSelect: fn() },
]

const meta = preview.meta({
    title: "Blocks/Releases/Releases list",
    component: ReleasesList,
    args: { releases: sampleReleases, onRetry: fn(), getActions: () => sampleActions },
    parameters: { bare: true },
    decorators: [
        (Story) => (
            <div className="flex h-[600px] flex-col">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})
export const Empty = meta.story({ args: { releases: [], onNew: fn() } })
export const NoMatch = meta.story({ args: { releases: [], onClearSearch: fn() } })
export const EmptyTrash = meta.story({ args: { releases: [], isTrash: true } })
export const CollapsedGroups = meta.story({
    beforeEach: () => {
        localStorage.setItem("denrei.releases.released-collapsed", "1")
        localStorage.setItem("denrei.releases.canceled-collapsed", "1")
        return () => {
            localStorage.removeItem("denrei.releases.released-collapsed")
            localStorage.removeItem("denrei.releases.canceled-collapsed")
        }
    },
})
export const Loading = meta.story({ args: { releases: [], isLoading: true } })
export const ErrorState = meta.story({ name: "Error", args: { releases: [], error: "Request failed (500)" } })
export const LongContent = meta.story({
    args: {
        releases: [
            { ...inProgressRelease, version: "2026.12.20-rc.12", name: LONG_TEXT },
            ...sampleReleases.slice(1),
            ...Array.from({ length: 40 }, (_, index) => ({
                ...releasedRelease,
                release_id: `old${index}`,
                version: `2.${index}`,
            })),
        ],
    },
})
export const Dark = meta.story({ globals: { theme: "dark" } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
