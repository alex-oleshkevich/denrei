import { HttpResponse, http } from "msw"
import { expect } from "storybook/test"
import { Route } from "@/routes/invite.$token"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const invitation = (email: string) =>
    http.get("/api/invitations/sample-token", () =>
        HttpResponse.json({
            workspace: { name: "Acme Studio", slug: "acme" },
            email,
            role: "member",
            invited_by_name: "Mira Kowal",
        }),
    )

const meta = preview.meta({
    title: "Pages/Auth/Invite",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ token: "sample-token" }} user={null} />,
    beforeEach({ msw }) {
        msw.use(invitation("sample.user@example.com"))
    },
})

export const SignedOut = meta.story({
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("link", { name: "Sign in to accept" })).toBeVisible()
        await expect(canvas.getByRole("link", { name: "Create an account" })).toBeVisible()
    },
})

export const SignedOutDark = meta.story({ globals: { theme: "dark" } })

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get("/api/invitations/sample-token", () => new Promise(() => undefined)))
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("heading", { name: "Loading invitation" })).toBeVisible()
    },
})

export const SignedInMatching = meta.story({
    render: () => <AppAt to={Route.to} params={{ token: "sample-token" }} user={sampleUser} />,
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("button", { name: "Accept invitation" })).toBeVisible()
    },
})

export const SignedInOtherEmail = meta.story({
    render: () => <AppAt to={Route.to} params={{ token: "sample-token" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(invitation("invited@acme.dev"))
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(/invited@acme.dev/)).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Sign out" })).toBeVisible()
    },
})

export const Expired = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/invitations/sample-token", () =>
                HttpResponse.json({ message: "Not found" }, { status: 404 }),
            ),
        )
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("heading", { name: "Invitation not available" })).toBeVisible()
    },
})
