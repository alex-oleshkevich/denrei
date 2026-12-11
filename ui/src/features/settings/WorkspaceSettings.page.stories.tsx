import { HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/settings/workspace"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const meta = preview.meta({
    title: "Pages/Settings/Workspace",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/:slug", () => HttpResponse.json({ session_close_days: 3 })))
    },
    play: settled,
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/:slug", () => new HttpResponse(null, { status: 500 })))
    },
})
