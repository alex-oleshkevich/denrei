import { HttpResponse, http, type JsonBodyType } from "msw"
import { Route } from "@/routes/$workspace/settings/runners"
import { sampleRunners, sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const listResponse = (body: JsonBodyType, status = 200) =>
    http.get("/api/workspaces/acme/runners", () => HttpResponse.json(body, { status }))

const meta = preview.meta({
    title: "Pages/Settings/Runners",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(listResponse(sampleRunners))
    },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const Empty = meta.story({
    beforeEach({ msw }) {
        msw.use(listResponse([]))
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/acme/runners", () => new Promise(() => {})))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(listResponse({ message: "Server error" }, 500))
    },
})

export const DeleteDialog = meta.story({})
