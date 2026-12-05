import { expect, mocked } from "storybook/test"
import { AppAt, clerkSession, screen, serverAnswers } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const SETTLE_MS = 300

const meCalls = () => mocked(fetch).mock.calls.filter(([url]) => url === "/api/me").length

const meta = preview.meta({
    title: "Screens/Auth/Sign in refused",
    parameters: screen,
    render: () => <AppAt to="/acme/inbox" auth={clerkSession} user={undefined} />,
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("alert")).toBeVisible()
        await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
        await expect(clerkSession.signOut).toHaveBeenCalledTimes(1)
        await expect(meCalls()).toBe(1)
    },
})

export const SignupClosed = meta.story({
    beforeEach: serverAnswers(403, "Sign-up is closed."),
    play: async (context) => {
        await meta.input.play?.(context)
        await expect(context.canvas.getByRole("alert")).toHaveTextContent("Sign-up is closed.")
    },
})

export const SessionRejected = meta.story({
    beforeEach: serverAnswers(401, "Unauthenticated."),
    globals: { theme: "dark" },
    play: async (context) => {
        await meta.input.play?.(context)
        await expect(context.canvas.getByRole("alert")).toHaveTextContent("did not accept your session")
    },
})
