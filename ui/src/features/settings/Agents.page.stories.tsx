import { HttpResponse, http, ws } from "msw"
import { Route } from "@/routes/$workspace/settings/agents"
import { sampleRunners, sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const liveSocket = ws.link("ws://*/api/workspaces/*/ws")

let liveClient: { send: (data: string) => void } | undefined

const meta = preview.meta({
    title: "Pages/Settings/Agents",
    parameters: screenParameters,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
    beforeEach({ msw }) {
        const agents = [{ user_id: "a-builder", name: "Builder", runner: null, is_assistant: false }]
        msw.use(
            http.get("/api/workspaces/acme/ai-providers", () => HttpResponse.json([])),
            http.get("/api/workspaces/acme/agent-settings", () => HttpResponse.json([])),
            http.get("/api/workspaces/acme/agent-choices", () => HttpResponse.json(agents)),
            http.post("/api/workspaces/acme/agents", async ({ request }) => {
                const { name } = (await request.json()) as { name: string }
                agents.push({ user_id: "a-new", name, runner: null, is_assistant: false })
                liveClient?.send(
                    JSON.stringify({
                        v: 1,
                        type: "delta",
                        sync_id: 1,
                        changes: [
                            {
                                model: "workspace_members",
                                id: "a-new",
                                action: "I",
                                data: {
                                    user_id: "a-new",
                                    name,
                                    email: "new@agents.invalid",
                                    kind: "agent",
                                    role: "member",
                                    status: "active",
                                    joined_at: "2026-12-14T09:00:00Z",
                                },
                            },
                        ],
                    }),
                )
                return HttpResponse.json({ user_id: "a-new", name, sync_id: 1 }, { status: 201 })
            }),
            http.get("/api/workspaces/acme/runners", () => HttpResponse.json(sampleRunners)),
            liveSocket.addEventListener("connection", ({ client }) => {
                liveClient = client
            }),
        )
    },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const NewAgent = meta.story({})
