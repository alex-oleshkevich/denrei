import { OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { delay, HttpResponse, http } from "msw"
import { expect, fn, screen, waitFor } from "storybook/test"
import { Route } from "@/routes/$workspace/sessions.$session_id"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters, settled } from "@/test/screen-story"
import { sampleAgentChoices, sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionPage } from "./SessionPage"
import type { SessionDetail } from "./sessions-data"

const WAIT = { timeout: 5000 }
const MS_PER_SECOND = 1000
const UNCONFIRMED_SECONDS = 15
const SESSION_URL = "/api/workspaces/:slug/sessions/:session_id"
const MOBILE = { viewport: { value: "mobile1", isRotated: false } }

const sessionNamed = (id: string) => sampleSessionDetails.find((session) => session.session_id === id) as SessionDetail

const posted = fn()

const mockSession = (session: SessionDetail) =>
    [
        http.get(SESSION_URL, () => HttpResponse.json(session)),
        http.get("/api/workspaces/:slug/agent-choices", () => HttpResponse.json(sampleAgentChoices)),
        http.post(`${SESSION_URL}/:action`, async ({ params, request }) => {
            posted(params.action, await request.json())
            return new HttpResponse(null, { status: 204 })
        }),
    ] as const

const sessionPage =
    (sessionId = "session-1") =>
    () => <AppAt to={Route.to} params={{ workspace: "acme", session_id: sessionId }} user={sampleUser} />

const meta = preview.meta({
    title: "Pages/Sessions/Session",
    component: SessionPage,
    args: { workspace: "acme", sessionId: "session-1" },
    parameters: screenParameters,
    render: sessionPage(),
    beforeEach({ msw }) {
        posted.mockClear()
        msw.use(...mockSession(sessionNamed("session-1")))
    },
})

export const Default = meta.story({
    play: async (context) => {
        await settled(context)
        const { canvas } = context
        const title = await canvas.findByRole(
            "heading",
            { level: 2, name: "Login button does nothing on Safari" },
            WAIT,
        )
        const header = title.parentElement as HTMLElement
        await expect(header).toHaveTextContent("Working")
        await expect(header).toHaveTextContent("Codex")
        await expect(header).toHaveTextContent("gpt-5")
        await expect(header).toHaveTextContent("low")
        await expect(canvas.getByRole("link", { name: /MOB-12/ })).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Stop" })).toBeVisible()
        await expect(canvas.queryByRole("tablist")).toBeNull()
    },
})

export const NeedsApproval = meta.story({
    render: sessionPage("session-2"),
    beforeEach({ msw }) {
        msw.use(...mockSession(sessionNamed("session-2")))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Waiting for approval", undefined, WAIT)).toBeVisible()
    },
})

export const UsageLimit = meta.story({
    render: sessionPage("session-6"),
    beforeEach({ msw }) {
        msw.use(...mockSession(sessionNamed("session-6")))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText(/Usage limit reached: 5-hour/, undefined, WAIT)).toBeVisible()
    },
})

export const Closed = meta.story({
    render: sessionPage("session-10"),
    beforeEach({ msw }) {
        msw.use(...mockSession(sessionNamed("session-10")))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("textbox", { name: "Message" }, WAIT)).toBeDisabled()
    },
})

export const Stop = meta.story({
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Stop" }, WAIT))
        await waitFor(() => expect(posted).toHaveBeenCalledWith("stop", {}))
    },
})

export const ForceStop = meta.story({
    beforeEach({ msw }) {
        const stopped = {
            ...sessionNamed("session-1"),
            stop_requested_at: new Date(Date.now() - UNCONFIRMED_SECONDS * MS_PER_SECOND).toISOString(),
        }
        msw.use(...mockSession(stopped))
    },
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Force stop" }, WAIT))
        await screen.findByRole("alertdialog", { name: "Force stop the session?" })
        await context.userEvent.click(await screen.findByRole("button", { name: "Force stop" }))
        await waitFor(() => expect(posted).toHaveBeenCalledWith("force-stop", {}))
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

export const PerfOpenUsage = meta.story({
    tags: ["perf", "!dev"],
    play: async (context) => {
        await settled(context)
        const trigger = await context.canvas.findByRole("button", { name: /Open usage/ }, WAIT)
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                if (!screen.queryByText("Context window")) return
                press(trigger)
                await waitFor(() => expect(screen.queryByText("Context window")).toBeNull())
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})
