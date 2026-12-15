import { HttpResponse, http, ws } from "msw"
import { expect, screen, waitFor } from "storybook/test"
import { Route } from "@/routes/$workspace/settings/agents"
import { sampleRunners, sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const members = [
    {
        user_id: sampleUser.user_id,
        name: sampleUser.name,
        email: sampleUser.email,
        kind: "human",
        role: "owner",
        status: "active",
        joined_at: "2025-03-04T09:00:00Z",
    },
    {
        user_id: "a-builder",
        name: "Builder",
        email: "builder@agents.invalid",
        kind: "agent",
        role: "member",
        status: "active",
        joined_at: "2026-12-01T09:00:00Z",
    },
    {
        user_id: "a-removed",
        name: "Removed bot",
        email: "removed@agents.invalid",
        kind: "agent",
        role: "member",
        status: "disabled",
        joined_at: "2026-11-01T09:00:00Z",
    },
]

const liveSocket = ws.link("ws://*/api/workspaces/*/ws")

let liveClient: { send: (data: string) => void } | undefined

const meta = preview.meta({
    title: "Pages/Settings/Agents",
    parameters: screenParameters,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/acme/members", () => HttpResponse.json({ members, invitations: [] })),
            http.post("/api/workspaces/acme/agents", async ({ request }) => {
                const { name } = (await request.json()) as { name: string }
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
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Builder")).toBeVisible()
        await expect(await context.canvas.findByText("Working")).toBeVisible()
        await expect(context.canvas.queryByText("Removed bot")).toBeNull()
    },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const NewAgent = meta.story({
    play: async (context) => {
        await meta.input.play?.(context)
        await context.userEvent.click(context.canvas.getByRole("button", { name: "New agent" }))
        await context.userEvent.type(await screen.findByLabelText("Name"), "Reviewer{Enter}")
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
        await expect(await context.canvas.findByText("Reviewer")).toBeVisible()
    },
})
