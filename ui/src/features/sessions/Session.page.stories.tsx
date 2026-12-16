import { delay, HttpResponse, http } from "msw"
import { expect, fn, screen, waitFor, within } from "storybook/test"
import { Route } from "@/routes/$workspace/sessions.$session_id"
import { fileOf, PIXEL_PNG, pasteFiles, pixelPng } from "@/test/attachment-files"
import { sampleUser } from "@/test/sample-data"
import { AppAt, ScreenAt, screen as screenParameters, settled } from "@/test/screen-story"
import { mockAgentChoices, mockSession, mockUploads } from "@/test/session-handlers"
import { sampleDeletedMembersSession, sampleRunnerDeletedSession, sampleSessionDetails } from "@/test/session-samples"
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
    () => (
        <ScreenAt path={`/acme/sessions/${sessionId}`}>
            <SessionPage workspace="acme" sessionId={sessionId} />
        </ScreenAt>
    )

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
        const aside = within(canvas.getByRole("complementary", { name: "Details" }))
        for (const text of ["Running", "MOB-12 Login button does nothing on Safari", "Claude Code", "opus-4.5", "high"])
            await expect(aside.getAllByText(text).length).toBeGreaterThan(0)
        await context.userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Also check Safari 16{Enter}")
        await expect(await canvas.findByText("Also check Safari 16", undefined, WAIT)).toBeVisible()
        await waitFor(() => expect(canvas.getByRole("textbox", { name: "Message" })).toHaveValue(""))
    },
})

export const Asking = meta.story({
    render: sessionPage("session-2"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(sessionNamed("session-2")))
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await expect(await canvas.findByText("Waiting for approval", undefined, WAIT)).toBeVisible()
        await expect(canvas.getByText("Run `just test` in the project folder?")).toBeVisible()
        canvas.getByRole("button", { name: /Allow once/ }).focus()
        await userEvent.keyboard("1")
        await waitFor(() => expect(posted).toHaveBeenCalledWith("approval:s2-e3", { option_id: "allow_once" }))
        await expect(await canvas.findByText(/^Approved: Allow once/, undefined, WAIT)).toBeVisible()
        await expect(canvas.queryByText("Waiting for approval")).toBeNull()
    },
})

export const Codex = meta.story({
    render: sessionPage("session-3"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(sessionNamed("session-3")))
    },
    play: async (context) => {
        await settled(context)
        const { canvas } = context
        await expect(await canvas.findByText("Codex has not reported its quotas.", undefined, WAIT)).toBeVisible()
        const aside = within(canvas.getByRole("complementary", { name: "Details" }))
        await expect(aside.getByText("ci-box-3")).toBeVisible()
        await expect(aside.getAllByText("Offline").length).toBeGreaterThan(0)
        await expect(canvas.queryByText("Idle")).toBeNull()
        await expect(canvas.getByText("Waiting for Codex's runner.")).toBeVisible()
        await expect(canvas.queryByText("$0.00")).toBeNull()
    },
})

const onlineQueued: SessionDetail = { ...sessionNamed("session-3"), runner: sessionNamed("session-1").runner }

export const QueuedPrompt = meta.story({
    render: sessionPage("session-3"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(onlineQueued))
    },
    play: async (context) => {
        await settled(context)
        const { canvas } = context
        const queued = await canvas.findByText("Now compare it with last week.", undefined, WAIT)
        await expect(queued).toBeVisible()
        await expect(canvas.getByText("Queued.")).toBeVisible()
        await expect(within(canvas.getByRole("log")).queryByText("Now compare it with last week.")).toBeNull()
        await expect(
            queued.compareDocumentPosition(canvas.getByRole("textbox", { name: "Message" })) &
                Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy()
    },
})

const offlineAsking: SessionDetail = { ...sessionNamed("session-2"), runner: sessionNamed("session-3").runner }

export const RunnerOffline = meta.story({
    render: sessionPage("session-2"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(offlineAsking))
    },
    play: async (context) => {
        await settled(context)
        const { canvas } = context
        const aside = within(await canvas.findByRole("complementary", { name: "Details" }, WAIT))
        await expect(await aside.findByText("ci-box-3", undefined, WAIT)).toBeVisible()
        await expect(aside.getAllByText("Asking").length).toBeGreaterThan(0)
        await expect(aside.queryByText("Offline")).toBeNull()
        await expect(canvas.getByRole("button", { name: /Allow once/ })).toBeDisabled()
        await expect(canvas.getByText("Claude Code is offline. Answer when it connects.")).toBeVisible()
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
        await expect(context.canvas.queryByRole("textbox", { name: "Message" })).toBeNull()
        await expect(context.canvas.getByRole("link", { name: "New session" })).toHaveAttribute(
            "href",
            "/acme/sessions/new",
        )
        await expect(context.canvas.queryByText(/^Working for/)).toBeNull()
        const aside = within(context.canvas.getByRole("complementary", { name: "Details" }))
        await expect(aside.getAllByText("Closed").length).toBeGreaterThan(0)
        await expect(aside.getByText("ci-box-3")).toBeVisible()
        await expect(aside.queryByText("Offline")).toBeNull()
        await expect(aside.getByText("143k of 272k tokens")).toBeVisible()
    },
})

export const ClosedRunnerDeleted = meta.story({
    render: sessionPage("session-9"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(sampleRunnerDeletedSession))
    },
    play: async (context) => {
        await settled(context)
        const aside = within(await context.canvas.findByRole("complementary", { name: "Details" }, WAIT))
        await expect(aside.getByText("Deleted runner")).toBeVisible()
        await expect(aside.queryByText("Offline")).toBeNull()
        await expect(context.canvas.getByText("This session is closed.")).toBeVisible()
    },
})

export const ClosedMembersDeleted = meta.story({
    render: sessionPage("session-10"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(sampleDeletedMembersSession))
    },
    play: async (context) => {
        await settled(context)
        const aside = within(await context.canvas.findByRole("complementary", { name: "Details" }, WAIT))
        await expect(aside.getByText("Deleted agent")).toBeVisible()
        await expect(context.canvas.getByText("This session is closed.")).toBeVisible()
    },
})

export const InTheApp = meta.story({
    render: () => <AppAt to={Route.to} params={{ workspace: "acme", session_id: "session-1" }} user={sampleUser} />,
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("button", { name: "Stop" }, WAIT)).toBeVisible()
        await expect(context.canvas.getAllByRole("link", { name: "Sessions" })).toHaveLength(2)
    },
})

export const DetailsHidden = meta.story({
    render: () => <div className="@container/panel w-[1280px]">{sessionPage()()}</div>,
    beforeEach: () => localStorage.removeItem("session-aside.wide"),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await expect(await canvas.findByText("Context window", undefined, WAIT)).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Hide Details" }))
        await expect(canvas.queryByText("Context window")).not.toBeVisible()
        await expect(localStorage.getItem("session-aside.wide")).toBe("0")
        await userEvent.click(canvas.getByRole("button", { name: "Show Details" }))
        await expect(canvas.getByText("Context window")).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Hide Details" }))
        await expect(canvas.queryByText("Context window")).not.toBeVisible()
        await expect(canvas.getByRole("button", { name: "Show Details" })).toBeVisible()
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

export const StopFromTheCommandMenu = meta.story({
    render: () => <AppAt to={Route.to} params={{ workspace: "acme", session_id: "session-1" }} user={sampleUser} />,
    play: async (context) => {
        await settled(context)
        await context.canvas.findByRole("button", { name: "Stop" }, WAIT)
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.type(await screen.findByRole("combobox"), "stop")
        await context.userEvent.keyboard("{Enter}")
        await waitFor(() => expect(posted).toHaveBeenCalledWith("stop", null))
    },
})

export const ChangeModel = meta.story({
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Model: opus-4.5" }, WAIT))
        await context.userEvent.click(await screen.findByRole("option", { name: "sonnet-4.5" }))
        await waitFor(() => expect(posted).toHaveBeenCalledWith("options", { model: "sonnet-4.5", effort: "high" }))
    },
})

export const ChangeEffortFromThePalette = meta.story({
    render: () => <AppAt to={Route.to} params={{ workspace: "acme", session_id: "session-1" }} user={sampleUser} />,
    play: async (context) => {
        await settled(context)
        await context.canvas.findByRole("button", { name: "Effort: high" }, WAIT)
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.click(await screen.findByText("Change effort…"))
        await context.userEvent.click(await screen.findByRole("option", { name: "medium" }))
        await waitFor(() => expect(posted).toHaveBeenCalledWith("options", { model: "opus-4.5", effort: "medium" }))
    },
})

export const SendWithFiles = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockUploads(posted))
    },
    play: async (context) => {
        await settled(context)
        const { canvas, canvasElement, userEvent } = context
        const field = await canvas.findByRole("textbox", { name: "Message" }, WAIT)
        await userEvent.click(field)
        await pasteFiles(userEvent, [pixelPng("pasted.png")])
        await userEvent.upload(
            canvasElement.querySelector("input[type=file]") as HTMLInputElement,
            fileOf("notes.md", "text/markdown", 900),
        )
        await expect(await canvas.findByText("900 B")).toBeVisible()
        await expect(canvas.getByTitle("notes.md")).toBeVisible()
        await userEvent.type(field, "Use these{Enter}")
        await waitFor(() =>
            expect(posted).toHaveBeenCalledWith("messages", {
                text: "Use these",
                file_ids: ["file-pasted.png", "file-notes.md"],
            }),
        )
        await expect(posted).toHaveBeenCalledWith("upload", { mime: "image/png", size: PIXEL_PNG.length })
        await expect(posted).toHaveBeenCalledWith("upload", { mime: "text/plain", size: 900 })
        await expect(posted).toHaveBeenCalledWith(
            "file",
            expect.objectContaining({ name: "notes.md", mime: "text/plain" }),
        )
        await expect(posted).toHaveBeenCalledWith(
            "file",
            expect.objectContaining({ name: "pasted.png", mime: "image/png" }),
        )
    },
})

export const NotFound = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SESSION_URL, () => HttpResponse.json({ message: "Not found" }, { status: 404 })))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Session not found", undefined, WAIT)).toBeVisible()
        await expect(context.canvas.getAllByText("Session not found")).toHaveLength(1)
        await expect(context.canvas.getByRole("link", { name: "Back to sessions" })).toHaveAttribute(
            "href",
            "/acme/sessions",
        )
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
        await expect(context.canvas.getByRole("link", { name: "Back to sessions" })).toBeVisible()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({
    globals: MOBILE,
    beforeEach: () => localStorage.removeItem("session-aside"),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const field = await canvas.findByRole("textbox", { name: "Message" }, WAIT)
        const band = canvas.getByRole("button", { name: /Details/ })
        await expect(band).toHaveTextContent("Running")
        await expect(band).toHaveTextContent("31%")
        await userEvent.click(band)
        await expect(canvas.getByText("Context window")).toBeVisible()
        await waitFor(() => expect(field.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight))
    },
})
