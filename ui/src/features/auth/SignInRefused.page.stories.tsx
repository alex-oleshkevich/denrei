import { HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import { AppAt, clerkSession, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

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
})

export const SignupClosed = meta.story({
    beforeEach({ msw }) {
        msw.use(meRefused(403, "Sign-up is closed."))
    },
})

export const SessionRejected = meta.story({
    beforeEach({ msw }) {
        msw.use(meRefused(401, "Unauthenticated."))
    },
    globals: { theme: "dark" },
})
