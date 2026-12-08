import { HttpResponse, http } from "msw"
import { expect, waitFor } from "storybook/test"
import { Route } from "@/routes/device"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const meta = preview.meta({
    title: "Pages/Auth/Device",
    parameters: screen,
    render: () => <AppAt to={Route.to} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(
            http.post("/api/oauth/device/lookup", () =>
                HttpResponse.json({
                    name: "Denrei CLI",
                    first_party: true,
                    created_at: new Date(Date.now() - 90_000).toISOString(),
                }),
            ),
            http.post("/api/oauth/device", () => new HttpResponse(null, { status: 204 })),
        )
    },
})

export const CodeEntry = meta.story({
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("heading", { name: "Connect a device" })).toBeVisible())
    },
})

export const WrongCode = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.post("/api/oauth/device/lookup", () =>
                HttpResponse.json(
                    { message: "Invalid", errors: { user_code: ["That code is not valid. Check it and try again."] } },
                    { status: 422 },
                ),
            ),
        )
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(await canvas.findByLabelText("Code"), "AAAA-AAAA")
        await userEvent.click(canvas.getByRole("button", { name: "Continue" }))
        await waitFor(() => expect(canvas.getByText("That code is not valid. Check it and try again.")).toBeVisible())
    },
})

export const TooManyAttempts = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.post("/api/oauth/device/lookup", () =>
                HttpResponse.json({ message: "Too many attempts. Try again later." }, { status: 429 }),
            ),
        )
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(await canvas.findByLabelText("Code"), "AAAA-AAAA")
        await userEvent.click(canvas.getByRole("button", { name: "Continue" }))
        await waitFor(() => expect(canvas.getByText("Too many attempts. Try again later.")).toBeVisible())
    },
})

export const Consent = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(await canvas.findByLabelText("Code"), "BCDF-GHJK")
        await userEvent.click(canvas.getByRole("button", { name: "Continue" }))
        await waitFor(() => expect(canvas.getByRole("heading", { name: "Connect Denrei CLI" })).toBeVisible())
        await expect(canvas.getByText(/Only allow this if you just ran/)).toBeVisible()
        await expect(canvas.getByText(/Requested 1 minute ago/)).toBeVisible()
        await expect(canvas.queryByText("Unverified app")).toBeNull()
    },
})

export const Connected = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(await canvas.findByLabelText("Code"), "BCDF-GHJK")
        await userEvent.click(canvas.getByRole("button", { name: "Continue" }))
        await userEvent.click(await canvas.findByRole("button", { name: "Allow" }))
        await waitFor(() => expect(canvas.getByRole("heading", { name: "Device connected" })).toBeVisible())
    },
})

export const Denied = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(await canvas.findByLabelText("Code"), "BCDF-GHJK")
        await userEvent.click(canvas.getByRole("button", { name: "Continue" }))
        await userEvent.click(await canvas.findByRole("button", { name: "Deny" }))
        await waitFor(() => expect(canvas.getByRole("heading", { name: "Request denied" })).toBeVisible())
    },
})

export const SignedOut = meta.story({
    render: () => <AppAt to={Route.to} user={null} />,
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("heading", { name: "Log in to Denrei" })).toBeVisible())
    },
})
