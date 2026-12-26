import { HttpResponse, http, type JsonBodyType } from "msw"
import { Route } from "@/routes/$workspace/settings/webhooks"
import { sampleLongWebhook, sampleUser, sampleWebhooks } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const WEBHOOKS_PATH = "/api/workspaces/acme/webhooks"

const listResponse = (body: JsonBodyType, status = 200) =>
    http.get(WEBHOOKS_PATH, () => HttpResponse.json(body, { status }))

const meta = preview.meta({
    title: "Pages/Settings/Webhooks",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(listResponse([...sampleWebhooks, sampleLongWebhook]))
    },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const Refused = meta.story({
    render: () => <AppAt to={Route.to} params={{ workspace: "globex" }} user={sampleUser} />,
})

export const Empty = meta.story({
    beforeEach({ msw }) {
        msw.use(listResponse([]))
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(WEBHOOKS_PATH, () => new Promise(() => {})))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(listResponse({ message: "Server error" }, 500))
    },
})
