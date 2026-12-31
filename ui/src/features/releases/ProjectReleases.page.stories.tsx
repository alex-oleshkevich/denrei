import { delay, HttpResponse, http } from "msw"
import type { WorkspaceMembership } from "@/auth/queries"
import { Route } from "@/routes/$workspace/projects.$key.releases.index"
import { mockReleases } from "@/test/release-handlers"
import { daysFromToday, sampleApps, sampleReleaseViews, sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { LONG_TEXT } from "./releases-sample"

const RELEASES_URL = "/api/workspaces/:slug/projects/:project_id/releases"
const STATUSES_URL = "/api/workspaces/:slug/projects/:project_id/release-statuses"

let workspaceNumber = 0

// The data layer caches collections per workspace across stories, so each story gets a workspace of its own.
const releasesPage = (search?: Record<string, string>) => {
    workspaceNumber += 1
    const slug = `story-releases-${workspaceNumber}`
    const user = { ...sampleUser, workspaces: [{ ...(sampleUser.workspaces[0] as WorkspaceMembership), slug }] }
    return () => <AppAt to={Route.to} params={{ workspace: slug, key: "MOB" }} search={search} user={user} />
}

const first = sampleReleaseViews[0] as (typeof sampleReleaseViews)[number]
const trashed = {
    ...first,
    release_id: "r9",
    version: "2.9",
    name: "Abandoned",
    status_id: "planned",
    stage: "planning" as const,
    deleted_at: `${daysFromToday(-2)}T10:00:00Z`,
}

const meta = preview.meta({
    title: "Pages/Releases/Releases",
    parameters: screen,
})

export const Default = meta.story({ render: releasesPage() })
export const Released = meta.story({ render: releasesPage({ state: "released" }) })
export const Canceled = meta.story({ render: releasesPage({ state: "canceled" }) })
export const AllReleases = meta.story({ render: releasesPage({ state: "all" }) })
export const FilteredByApp = meta.story({ render: releasesPage({ app: sampleApps[2]?.app_id ?? "" }) })
export const OrderedByProgress = meta.story({ render: releasesPage({ orderBy: "progress" }) })
export const NoMatch = meta.story({ render: releasesPage({ state: "released", app: sampleApps[3]?.app_id ?? "" }) })
export const EmptyTab = meta.story({
    render: releasesPage({ state: "released" }),
    beforeEach({ msw }) {
        msw.use(...mockReleases(sampleReleaseViews.filter((release) => release.stage !== "released")))
    },
})

export const Empty = meta.story({
    render: releasesPage(),
    beforeEach({ msw }) {
        msw.use(...mockReleases([]))
    },
})

export const Loading = meta.story({
    render: releasesPage(),
    beforeEach({ msw }) {
        msw.use(http.get(RELEASES_URL, async () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    render: releasesPage(),
    beforeEach({ msw }) {
        msw.use(http.get(RELEASES_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})

export const Trashed = meta.story({
    render: releasesPage({ state: "trashed" }),
    beforeEach({ msw }) {
        msw.use(...mockReleases([...sampleReleaseViews, trashed]))
    },
})

export const EmptyTrash = meta.story({ render: releasesPage({ state: "trashed" }) })

export const LongContent = meta.story({
    render: releasesPage(),
    beforeEach({ msw }) {
        msw.use(
            ...mockReleases([
                { ...first, release_id: "r0", version: "2026.12.20-rc.12", name: LONG_TEXT },
                ...sampleReleaseViews,
            ]),
        )
    },
})

export const StatusesLoadError = meta.story({
    render: releasesPage(),
    beforeEach({ msw }) {
        msw.use(http.get(STATUSES_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})

export const Dark = meta.story({ render: releasesPage(), globals: { theme: "dark" } })

export const Mobile = meta.story({
    render: releasesPage(),
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
