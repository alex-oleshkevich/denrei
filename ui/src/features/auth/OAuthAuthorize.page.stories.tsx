import { HttpResponse, http } from "msw"
import { expect, waitFor } from "storybook/test"
import { Route } from "@/routes/oauth.authorize"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const search = {
    client_id: "client-1",
    redirect_uri: "http://127.0.0.1:8080/callback",
    response_type: "code",
    code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    code_challenge_method: "S256",
}

const agentMembers = [
    {
        user_id: "a-builder",
        name: "Builder",
        email: "builder@agents.invalid",
        kind: "agent",
        role: "member",
        status: "active",
        joined_at: "2026-12-01T09:00:00Z",
    },
]

const meta = preview.meta({
    title: "Pages/Auth/OAuthAuthorize",
    parameters: screen,
    render: () => <AppAt to={Route.to} search={search} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/oauth/clients/client-1", () => HttpResponse.json({ name: "Claude Code", runner: false })),
        )
        msw.use(http.get("/api/workspaces/acme/members", () => HttpResponse.json({ members: [], invitations: [] })))
    },
})

export const Consent = meta.story({
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("heading", { name: "Connect Claude Code" })).toBeVisible())
        await expect(canvas.getByRole("button", { name: "Allow" })).toBeVisible()
    },
})

export const RunnerSignIn = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/oauth/clients/client-1", () => HttpResponse.json({ name: "Denrei Runner", runner: true })),
            http.get("/api/workspaces/acme/members", () =>
                HttpResponse.json({ members: agentMembers, invitations: [] }),
            ),
        )
    },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("heading", { name: "Connect Denrei Runner" })).toBeVisible())
        await waitFor(() => expect(canvas.getByRole("button", { name: "Act as: Builder" })).toBeVisible())
        await expect(canvas.queryByRole("switch", { name: "Can make changes" })).toBeNull()
    },
})

export const PerProject = meta.story({
    render: () => (
        <AppAt to={Route.to} search={{ ...search, resource: "https://denrei.dev/mcp/pay" }} user={sampleUser} />
    ),
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("heading", { name: "Connect Claude Code" })).toBeVisible())
        await expect(canvas.queryByRole("button", { name: /^Projects: / })).toBeNull()
    },
})

export const UnknownClient = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/oauth/clients/client-1", () => HttpResponse.json({ message: "Not found" }, { status: 404 })),
        )
    },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("heading", { name: "Invalid request" })).toBeVisible())
    },
})

export const SignedOut = meta.story({
    render: () => <AppAt to={Route.to} search={search} user={null} />,
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("heading", { name: "Log in to Denrei" })).toBeVisible())
    },
})
