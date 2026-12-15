import { HttpResponse, http } from "msw"
import { expect, fn, waitFor } from "storybook/test"
import { queryClient } from "@/lib/query-client"
import { Route } from "@/routes/oauth.authorize"
import { sampleProjects, sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { RunnerConsentScreen } from "./RunnerConsentScreen"

const search = {
    client_id: "denrei-runner",
    redirect_uri: "http://127.0.0.1:8080/callback",
    response_type: "code",
    code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    code_challenge_method: "S256",
}

const builder = {
    user_id: "a-builder",
    name: "Builder",
    email: "builder@agents.invalid",
    kind: "agent",
    role: "member",
    status: "active",
    joined_at: "2026-12-01T09:00:00Z",
}

const membersReply = (resolver: Parameters<typeof http.get>[1]) => http.get("/api/workspaces/acme/members", resolver)

const meta = preview.meta({
    component: RunnerConsentScreen,
    title: "Blocks/Auth/Runner consent",
    args: {
        clientName: "Denrei Runner",
        canWrite: true,
        workspaces: [{ slug: "acme", name: "Acme Studio" }],
        workspace: "acme",
        onWorkspaceChange: fn(),
        projects: sampleProjects,
        onDecide: fn(async () => undefined),
    },
    parameters: screen,
    render: () => <AppAt to={Route.to} search={search} user={sampleUser} />,
    beforeEach({ msw }) {
        queryClient.clear()
        msw.use(
            http.get("/api/oauth/clients/denrei-runner", () =>
                HttpResponse.json({ name: "Denrei Runner", runner: true }),
            ),
            membersReply(() => HttpResponse.json({ members: [builder], invitations: [] })),
        )
    },
})

export const Loaded = meta.story({
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("button", { name: "Act as: Builder" })).toBeVisible())
    },
})

export const AgentsFailed = meta.story({
    beforeEach({ msw }) {
        msw.use(membersReply(() => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByText("Could not load agents. Try again.")).toBeVisible())
        await expect(canvas.queryByText(/No agents yet/)).toBeNull()
    },
})
