import { fn } from "storybook/test"
import { daysFromToday, sampleApps, sampleReleaseViews } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { ReleasesList } from "./ReleasesList"
import { LONG_TEXT, sampleLink } from "./releases-sample"
import { visibleReleases } from "./releases-search"

const sampleActions = [
    { id: "release-ship", label: "Release…", onSelect: fn() },
    { id: "release-copy-link", label: "Copy link", onSelect: fn() },
]

const releases = sampleReleaseViews.map((release) => ({
    ...release,
    link: sampleLink(release.release_id),
    listedApps: release.apps
        .map((app) => ({ ...app, name: sampleApps.find(({ app_id }) => app_id === app.app_id)?.name ?? "" }))
        .sort((a, b) => Number(b.delivery_category === "failed") - Number(a.delivery_category === "failed")),
}))
const active = visibleReleases(releases, {}, "")
const trashed = visibleReleases(releases, { state: "all" }, "")
    .slice(0, 1)
    .map((release) => ({
        ...release,
        deleted_at: `${daysFromToday(-2)}T10:00:00Z`,
    }))

const meta = preview.meta({
    title: "Blocks/Releases/Releases list",
    component: ReleasesList,
    args: {
        releases: active,
        search: {},
        hasReleases: true,
        onRetry: fn(),
        onNew: fn(),
        onRestore: fn(),
        onSearchChange: fn(),
        getActions: () => sampleActions,
    },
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
export const Empty = meta.story({ args: { releases: [], hasReleases: false } })
export const NoMatch = meta.story({ args: { releases: [], onClearFilters: fn() } })
export const EmptyTab = meta.story({ args: { releases: [], search: { state: "released" } } })
export const EmptyTrash = meta.story({ args: { releases: [], search: { state: "trashed" } } })
export const Trashed = meta.story({ args: { releases: trashed, search: { state: "trashed" } } })
export const AllReleases = meta.story({
    args: { releases: visibleReleases(releases, { state: "all" }, ""), search: { state: "all" } },
})
export const Loading = meta.story({ args: { releases: [], isLoading: true } })
export const ErrorState = meta.story({ name: "Error", args: { releases: [], error: "Request failed (500)" } })
export const LongContent = meta.story({
    args: {
        releases: active.map((release) => ({ ...release, version: "2026.12.20-rc.12", name: LONG_TEXT })),
    },
})
export const Dark = meta.story({ globals: { theme: "dark" } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
