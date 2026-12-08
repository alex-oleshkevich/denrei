import { HttpResponse, http } from "msw"
import { expect } from "storybook/test"
import { Route } from "@/routes/$workspace/settings/agents"
import { sampleRunners, sampleUser } from "@/test/sample-data"
import { AppAt, screen, settled } from "@/test/screen-story"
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

const meta = preview.meta({
    title: "Pages/Settings/Agents",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/acme/members", () => HttpResponse.json({ members, invitations: [] })),
            http.get("/api/workspaces/acme/runners", () => HttpResponse.json(sampleRunners)),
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
