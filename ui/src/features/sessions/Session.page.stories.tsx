import { delay, HttpResponse, http } from "msw"
import { expect, fn, waitFor } from "storybook/test"
import { Route } from "@/routes/$workspace/sessions.$session_id"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters, settled } from "@/test/screen-story"
import { mockAgentChoices, mockSession } from "@/test/session-handlers"
import { sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionPage } from "./SessionPage"
import type { SessionDetail } from "./sessions-data"

const WAIT = { timeout: 5000 }
const SESSION_URL = "/api/workspaces/:slug/sessions/:session_id"
const MOBILE = { viewport: { value: "mobile1", isRotated: false } }

const sessionNamed = (id: string) => sampleSessionDetails.find((session) => session.session_id === id) as SessionDetail

const posted = fn()

const sessionPage =
    (sessionId = "session-1") =>
    () => <AppAt to={Route.to} params={{ workspace: "acme", session_id: sessionId }} user={sampleUser} />

const handlersFor = (session: SessionDetail) => [...mockSession(session, posted), ...mockAgentChoices()]

const meta = preview.meta({
    title: "Pages/Sessions/Session",
    component: SessionPage,
    args: { workspace: "acme", sessionId: "session-1" },
    parameters: screenParameters,
    render: sessionPage(),
    beforeEach({ msw }) {
        posted.mockClear()
        msw.use(...handlersFor(sessionNamed("session-1")))
    },
})

export const Default = meta.story({
    play: async (context) => {
        await settled(context)
        const { canvas } = context
        await expect(await canvas.findByText("Login button does nothing on Safari", undefined, WAIT)).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Stop" })).toBeVisible()
        await expect(canvas.getByRole("link", { name: "Sessions" })).toHaveAttribute("href", "/acme/sessions")
    },
})

export const Asking = meta.story({
    render: sessionPage("session-2"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(sessionNamed("session-2")))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Waiting for approval", undefined, WAIT)).toBeVisible()
    },
})

export const UsageLimit = meta.story({
    render: sessionPage("session-4"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(sessionNamed("session-4")))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText(/^Usage limit reached\./, undefined, WAIT)).toBeVisible()
    },
})

export const Closed = meta.story({
    render: sessionPage("session-7"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(sessionNamed("session-7")))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("This session is closed.", undefined, WAIT)).toBeVisible()
        await expect(context.canvas.queryByRole("button", { name: "Stop" })).toBeNull()
    },
})

export const Stop = meta.story({
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Stop" }, WAIT))
        await waitFor(() => expect(posted).toHaveBeenCalledWith("stop", null))
        await expect(await context.canvas.findByRole("button", { name: "Stopping…" })).toBeDisabled()
    },
})

export const NotFound = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SESSION_URL, () => HttpResponse.json({ message: "Not found" }, { status: 404 })))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Session not found", { selector: "p" }, WAIT)).toBeVisible()
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SESSION_URL, async () => delay("infinite")))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("status", { name: "Loading session" }, WAIT)).toBeVisible()
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SESSION_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("button", { name: "Reload" }, WAIT)).toBeVisible()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: MOBILE })
