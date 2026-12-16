import { HttpResponse, http } from "msw"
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
                    runner: false,
                    created_at: new Date(Date.now() - 90_000).toISOString(),
                }),
            ),
            http.post("/api/oauth/device", () => new HttpResponse(null, { status: 204 })),
            http.get("/api/workspaces/acme/members", () => HttpResponse.json({ members: [], invitations: [] })),
        )
    },
})

export const CodeEntry = meta.story({})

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
})

export const TooManyAttempts = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.post("/api/oauth/device/lookup", () =>
                HttpResponse.json({ message: "Too many attempts. Try again later." }, { status: 429 }),
            ),
        )
    },
})

export const Consent = meta.story({})

export const RunnerConsent = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.post("/api/oauth/device/lookup", () =>
                HttpResponse.json({ name: "Denrei Runner", runner: true, created_at: new Date().toISOString() }),
            ),
            http.get("/api/workspaces/acme/members", () =>
                HttpResponse.json({
                    members: [
                        {
                            user_id: "a-builder",
                            name: "Builder",
                            email: "builder@agents.invalid",
                            kind: "agent",
                            role: "member",
                            status: "active",
                            joined_at: "2026-12-01T09:00:00Z",
                        },
                    ],
                    invitations: [],
                }),
            ),
        )
    },
})

export const Connected = meta.story({})

export const ConnectedToChosenProjects = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.post("/api/oauth/device", () => {
                return new HttpResponse(null, { status: 204 })
            }),
        )
    },
})

export const Denied = meta.story({})

export const SignedOut = meta.story({
    render: () => <AppAt to={Route.to} user={null} />,
})
