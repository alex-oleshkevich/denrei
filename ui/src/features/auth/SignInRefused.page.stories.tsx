import { HttpResponse, http } from "msw"
import { expect, fn } from "storybook/test"
import { AppAt, clerkSession, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const SETTLE_MS = 300

const meRequests = fn()

const meRefused = (status: number, message: string) =>
    http.get("/api/me", () => {
        meRequests()
        return HttpResponse.json({ message }, { status })
    })

const meta = preview.meta({
    title: "Pages/Auth/Sign in refused",
    parameters: screen,
    render: () => <AppAt to="/acme/inbox" auth={clerkSession} user={undefined} />,
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("alert")).toBeVisible()
        await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
        await expect(clerkSession.signOut).toHaveBeenCalledTimes(1)
        await expect(meRequests).toHaveBeenCalledTimes(1)
    },
})

export const SignupClosed = meta.story({
    beforeEach({ msw }) {
        msw.use(meRefused(403, "Sign-up is closed."))
    },
    play: async (context) => {
        await meta.input.play?.(context)
        await expect(context.canvas.getByRole("alert")).toHaveTextContent("Sign-up is closed.")
    },
})

export const SessionRejected = meta.story({
    beforeEach({ msw }) {
        msw.use(meRefused(401, "Unauthenticated."))
    },
    globals: { theme: "dark" },
    play: async (context) => {
        await meta.input.play?.(context)
        await expect(context.canvas.getByRole("alert")).toHaveTextContent("did not accept your session")
    },
})
