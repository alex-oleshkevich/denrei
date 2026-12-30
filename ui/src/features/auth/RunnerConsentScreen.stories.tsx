import { HttpResponse, http } from "msw"
import { fn } from "storybook/test"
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
    is_assistant: false,
    runner: null,
}

const choicesReply = (resolver: Parameters<typeof http.get>[1]) =>
    http.get("/api/workspaces/acme/agent-choices", resolver)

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
            choicesReply(() =>
                HttpResponse.json([
                    builder,
                    { ...builder, user_id: "assistant", name: "Assistant", is_assistant: true },
                ]),
            ),
        )
    },
})

export const Loaded = meta.story({})

export const AgentsFailed = meta.story({
    beforeEach({ msw }) {
        msw.use(choicesReply(() => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})
