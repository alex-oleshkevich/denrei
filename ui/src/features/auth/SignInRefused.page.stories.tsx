import { expect, mocked } from "storybook/test"
import { AppAt, clerkSession, screen, serverAnswers } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const SETTLE_MS = 300

/** How many times the page asked the server who the user is. */
const meCalls = () => mocked(fetch).mock.calls.filter(([url]) => url === "/api/me").length

/**
 * The browser holds a Clerk session the server refuses. The guard ends that session once and sends the user to /sign-in
 * with the reason; it must not ask /api/me again. The password-mode sign-in stands in for Clerk's own form, which needs
 * Clerk's servers: the guard and the message are the same.
 */
const meta = preview.meta({
    title: "Pages/Auth/SignInRefused",
    parameters: screen,
    render: () => <AppAt to="/acme/inbox" auth={clerkSession} user={undefined} />,
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("alert")).toBeVisible()
        await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
        await expect(clerkSession.signOut).toHaveBeenCalledTimes(1)
        await expect(meCalls()).toBe(1)
    },
})

/** AUTH_SIGNUP=closed and a new Clerk user: /api/me answers 403. */
export const SignupClosed = meta.story({
    beforeEach: serverAnswers(403, "Sign-up is closed."),
    play: async (context) => {
        await meta.input.play?.(context)
        await expect(context.canvas.getByRole("alert")).toHaveTextContent("Sign-up is closed.")
    },
})

/** A valid Clerk session whose token the server will not verify: /api/me answers 401. */
export const SessionRejected = meta.story({
    beforeEach: serverAnswers(401, "Unauthenticated."),
    globals: { theme: "dark" },
    play: async (context) => {
        await meta.input.play?.(context)
        await expect(context.canvas.getByRole("alert")).toHaveTextContent("did not accept your session")
    },
})
