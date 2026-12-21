import { delay, HttpResponse, http } from "msw"
import { closeOverlay, openOverlay } from "@/commands"
import { Route } from "@/routes/$workspace/settings/projects.$key_.apps"
import { mockApps } from "@/test/release-handlers"
import { sampleApps, sampleUser, sampleWorkspaces } from "@/test/sample-data"
import { AppAt, screen as screenParameters } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const APPS_PATH = "/api/workspaces/:slug/projects/:project_id/apps"
const [web, , , desktop] = sampleApps

type AppsAtProps = { workspace: string; app_id?: string }

function AppsAt({ workspace, app_id }: AppsAtProps) {
    const user = { ...sampleUser, workspaces: sampleWorkspaces.slice(0, 1).map((own) => ({ ...own, slug: workspace })) }
    return (
        <AppAt
            to={Route.to}
            params={{ workspace, key: "MOB" }}
            search={app_id ? { app: app_id } : undefined}
            user={user}
        />
    )
}

// Each state has its own workspace slug, because the live collections outlive a story.
const meta = preview.meta({
    title: "Pages/Settings/Apps",
    component: AppsAt,
    parameters: screenParameters,
    args: { workspace: "acme" },
})

export const Default = meta.story({})

export const Empty = meta.story({
    args: { workspace: "empty" },
    beforeEach({ msw }) {
        msw.use(...mockApps([]))
    },
})

export const Loading = meta.story({
    args: { workspace: "loading" },
    beforeEach({ msw }) {
        msw.use(http.get(APPS_PATH, () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    args: { workspace: "failing" },
    beforeEach({ msw }) {
        msw.use(http.get(APPS_PATH, () => HttpResponse.json({}, { status: 500 })))
    },
})

export const LongContent = meta.story({
    args: { workspace: "long" },
    beforeEach({ msw }) {
        msw.use(
            ...mockApps(
                sampleApps.map((app) => ({
                    ...app,
                    name: `${app.name} for enterprise accounts with single sign-on, audit exports and billing pages`,
                    live_version: app.live_version && `${app.live_version}-release-candidate-with-a-long-build-suffix`,
                })),
            ),
        )
    },
})

export const NewApp = meta.story({
    beforeEach() {
        openOverlay("createApp")
        return () => closeOverlay()
    },
})

export const VersionHistory = meta.story({
    args: { app_id: web?.app_id },
})

export const NoVersionYet = meta.story({
    args: { app_id: desktop?.app_id },
})

export const UnknownApp = meta.story({
    args: { app_id: "01900000-0000-7000-8000-000000000999" },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const VersionHistoryMobile = meta.story({
    args: { app_id: web?.app_id },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
