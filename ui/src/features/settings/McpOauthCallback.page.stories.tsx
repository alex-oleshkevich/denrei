import { HttpResponse, http } from "msw"
import { Route } from "@/routes/settings.mcp-servers.oauth.callback"
import { sampleMcpServers, sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { OAUTH_WORKSPACE_KEY } from "./mcp/mcp-servers-data"

const CALLBACK_PATH = "/api/workspaces/acme/mcp-oauth/callback"
const CODE_ERROR = "The server refused this sign-in. Try again."

const meta = preview.meta({
    title: "Pages/Settings/McpOauthCallback",
    parameters: screen,
    render: () => <AppAt to={Route.to} search={{ code: "sample-code", state: "sample-state" }} user={sampleUser} />,
    beforeEach({ msw }) {
        sessionStorage.setItem(OAUTH_WORKSPACE_KEY, "acme")
        msw.use(
            http.post(CALLBACK_PATH, () => HttpResponse.json(sampleMcpServers[0])),
            http.get("/api/workspaces/acme/mcp-servers", () => HttpResponse.json(sampleMcpServers)),
        )
        return () => sessionStorage.removeItem(OAUTH_WORKSPACE_KEY)
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.post(CALLBACK_PATH, () => new Promise(() => {})))
    },
})

export const Success = meta.story()

export const SignInError = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.post(CALLBACK_PATH, () =>
                HttpResponse.json({ message: CODE_ERROR, errors: { code: [CODE_ERROR] } }, { status: 422 }),
            ),
        )
    },
})

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
