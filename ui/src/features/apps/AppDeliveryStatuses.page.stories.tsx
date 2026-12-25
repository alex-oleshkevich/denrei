import { delay, HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/settings/projects.$key.apps"
import { sampleApps, sampleUser, sampleWorkspaces } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const STATUSES_URL = "/api/workspaces/:slug/projects/:project_id/apps/:app_id/delivery-statuses"
const [web, ios] = sampleApps

type StatusesAtProps = { workspace: string; app_id?: string }

function StatusesAt({ workspace, app_id }: StatusesAtProps) {
    const user = { ...sampleUser, workspaces: sampleWorkspaces.slice(0, 1).map((own) => ({ ...own, slug: workspace })) }
    return (
        <AppAt
            to={Route.to}
            params={{ workspace, key: "MOB" }}
            search={{ app: app_id ?? "", statuses: "true" }}
            user={user}
        />
    )
}

// Each state has its own workspace slug, because the live collections outlive a story.
const meta = preview.meta({
    title: "Pages/Settings/App delivery statuses",
    component: StatusesAt,
    parameters: screen,
    args: { workspace: "delivery-store", app_id: ios?.app_id },
})

export const AppStore = meta.story({})

export const WebOrServer = meta.story({ args: { workspace: "delivery-web", app_id: web?.app_id } })

export const Loading = meta.story({
    args: { workspace: "delivery-loading" },
    beforeEach({ msw }) {
        msw.use(http.get(STATUSES_URL, () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    args: { workspace: "delivery-failing" },
    beforeEach({ msw }) {
        msw.use(http.get(STATUSES_URL, () => HttpResponse.json({}, { status: 500 })))
    },
})

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
