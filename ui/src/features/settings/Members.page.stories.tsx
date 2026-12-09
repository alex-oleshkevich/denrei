import { HttpResponse, http, type JsonBodyType, ws } from "msw"
import { expect, waitFor, within } from "storybook/test"
import { Route } from "@/routes/$workspace/settings/members"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const liveSocket = ws.link("ws://*/api/workspaces/*/ws")

const membersList = {
    members: [
        {
            user_id: sampleUser.user_id,
            name: sampleUser.name,
            email: sampleUser.email,
            role: "owner",
            status: "active",
            joined_at: "2025-03-04T09:00:00Z",
        },
        {
            user_id: "u-mira",
            name: "Mira Kowal",
            email: "mira@acme.dev",
            role: "admin",
            status: "active",
            joined_at: "2025-04-12T09:00:00Z",
        },
        {
            user_id: "u-lena",
            name: "Lena Brandt",
            email: "lena@acme.dev",
            role: "member",
            status: "disabled",
            joined_at: "2025-01-09T09:00:00Z",
        },
    ],
    invitations: [
        {
            invitation_id: "inv-omar",
            email: "omar@acme.dev",
            role: "member",
            invited_at: "2026-12-03T09:00:00Z",
            expires_at: "2026-12-10T09:00:00Z",
        },
    ],
}

const listResponse = (body: JsonBodyType, status = 200) =>
    http.get("/api/workspaces/acme/members", () => HttpResponse.json(body, { status }))

const meta = preview.meta({
    title: "Pages/Settings/Members",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(listResponse(membersList))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("omar@acme.dev")).toBeVisible()
    },
})

export const Default = meta.story()

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(listResponse({ message: "Server error" }, 500))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("alert")).toHaveTextContent("Could not load members")
    },
})

export const AccessRevoked = meta.story({
    beforeEach({ msw }) {
        msw.use(liveSocket.addEventListener("connection", ({ client }) => client.close(4403, "revoked")))
    },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByText("You no longer have access to this workspace.")).toBeVisible())
        await expect(canvas.queryByText("Offline")).toBeNull()
    },
})

const INVITE_URL = "https://denrei.dev/invite/token0for0stories"

export const CopyInviteLink = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.post("/api/workspaces/acme/members", async ({ request }) => {
                const body = (await request.json()) as { send_email?: boolean }
                return HttpResponse.json(
                    { invited: [], invite_url: body.send_email === false ? INVITE_URL : null, sync_id: 0 },
                    { status: 201 },
                )
            }),
        )
    },
    play: async (context) => {
        Object.defineProperty(navigator, "clipboard", {
            value: { writeText: () => Promise.resolve() },
            configurable: true,
        })
        await settled(context)
        const body = within(context.canvasElement.ownerDocument.body)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Invite members" }))
        await context.userEvent.type(await body.findByLabelText("Email addresses"), "jane@acme.dev")
        await context.userEvent.click(body.getByRole("button", { name: "Copy invite link" }))
        await expect(await body.findByText("Copied invite link")).toBeVisible()
        await waitFor(() => expect(body.queryByRole("dialog", { name: "Invite members" })).not.toBeInTheDocument())
    },
})
