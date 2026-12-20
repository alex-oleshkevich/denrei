import { HttpResponse, http, type JsonBodyType } from "msw"
import { Route } from "@/routes/$workspace/settings/integrations.github"
import { sampleConfigs, sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const LIST_PATH = "/api/workspaces/acme/github"

const listResponse = (body: JsonBodyType, status = 200) =>
    http.get(LIST_PATH, () => HttpResponse.json(body, { status }))

const account = (state: string) => ({ data: [{ code_host_id: "1", account_name: "northstar-labs", state }] })

const meta = preview.meta({
    title: "Pages/Settings/GitHub",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(listResponse(account("active")))
    },
})

export const Connected = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const NotConnected = meta.story({
    beforeEach({ msw }) {
        msw.use(listResponse({ data: [] }))
    },
})

export const Suspended = meta.story({
    beforeEach({ msw }) {
        msw.use(listResponse(account("suspended")))
    },
})

export const Disconnected = meta.story({
    beforeEach({ msw }) {
        msw.use(listResponse(account("disconnected")))
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(LIST_PATH, () => new Promise(() => {})))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(listResponse({ message: "Server error" }, 500))
    },
})

export const NoGithubApp = meta.story({
    render: () => (
        <AppAt
            to={Route.to}
            params={{ workspace: "acme" }}
            user={sampleUser}
            config={{ ...sampleConfigs.password, github_app_configured: false }}
        />
    ),
})
