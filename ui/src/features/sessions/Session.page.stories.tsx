import type { StoryContext } from "@storybook/react-vite"
import { focusManager, onlineManager } from "@tanstack/react-query"
import type { RouterHistory } from "@tanstack/react-router"
import { delay, HttpResponse, http, type RequestHandler } from "msw"
import { expect, fn, screen, waitFor, within } from "storybook/test"
import { Route } from "@/routes/$workspace/sessions.$session_id"
import { fileOf, PIXEL_PNG, pasteFiles, pixelPng } from "@/test/attachment-files"
import { sampleUser } from "@/test/sample-data"
import { AppAt, ScreenAt, screen as screenParameters, settled } from "@/test/screen-story"
import {
    CONFLICT,
    mockAgentChoices,
    mockSession,
    mockUploads,
    NOT_FOUND,
    SIGNED_PUT_URL,
} from "@/test/session-handlers"
import { sampleDeletedMembersSession, sampleRunnerDeletedSession, sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionPage } from "./SessionPage"
import { type PromptEntry, type SessionDetail, type SessionEntry, waitingMessages } from "./sessions-data"

const WAIT = { timeout: 5000 }
const SESSION_URL = "/api/workspaces/:slug/sessions/:session_id"
const MOBILE = { viewport: { value: "mobile1", isRotated: false } }
const AT_BOTTOM_TOLERANCE_PX = 2
const SETTLE_MS = 300
const EDGE_TOLERANCE_PX = 1
const SLOW_UPLOAD_MS = 1500
const SHORT_UPLOAD_MS = 300
const SLOW_REQUEST_MS = 500

const sessionNamed = (id: string) => sampleSessionDetails.find((session) => session.session_id === id) as SessionDetail

const posted = fn()

const sessionPage =
    (sessionId = "session-1") =>
    () => (
        <ScreenAt path={`/acme/sessions/${sessionId}`}>
            <SessionPage workspace="acme" sessionId={sessionId} />
        </ScreenAt>
    )

const appPage =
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
        localStorage.removeItem("session-send-mode")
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

export const WaitingMessage = meta.story({
    render: sessionPage("session-3"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(onlineQueued))
    },
    play: async (context) => {
        await settled(context)
        const { canvas } = context
        const waiting = await canvas.findByText("Now compare it with last week.", undefined, WAIT)
        await expect(waiting).toBeVisible()
        await expect(canvas.queryByText("Queued.")).toBeNull()
        await expect(within(canvas.getByRole("log")).queryByText("Now compare it with last week.")).toBeNull()
        await expect(
            waiting.compareDocumentPosition(canvas.getByRole("textbox", { name: "Message" })) &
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
                mode: "queue",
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

const working = sessionNamed("session-1")
const template = waitingMessages(sessionNamed("session-3").entries)[0] as PromptEntry

const waitingEntry = (entry_id: string, text: string, queue_position: number, extra: Partial<PromptEntry> = {}) => ({
    ...template,
    entry_id,
    text,
    queue_position,
    ...extra,
})

const workingWith = (...entries: SessionEntry[]): SessionDetail => ({
    ...working,
    entries: [...working.entries, ...entries],
})

const threeWaiting = [
    waitingEntry("w-1", "Group the failures by country.", 0),
    waitingEntry("w-2", "Then list the three biggest merchants.", 1),
    waitingEntry("w-3", "Draft a summary for the finance channel.", 2),
]

const liveChange = { isTaken: false, isRunning: false }

type Msw = { use: (...handlers: RequestHandler[]) => void }

const usingSession = (session: SessionDetail, setup?: (msw: Msw) => void) => ({
    render: appPage(session.session_id),
    beforeEach({ msw }: { msw: Msw }) {
        msw.use(...handlersFor(session))
        setup?.(msw)
    },
})

const canvasElementRow = (canvasElement: HTMLElement, id: string) =>
    canvasElement.querySelector(`[data-message-id="${id}"]`) as HTMLElement

const messageField = (canvas: Pick<typeof screen, "getByRole">) => canvas.getByRole("textbox", { name: "Message" })

const waitingRow = (text: string) => within(screen.getByRole("list", { name: "Waiting messages" })).getByText(text)

export const QueueWhileWorking = meta.story({
    ...usingSession(working),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await userEvent.type(await canvas.findByRole("textbox", { name: "Message" }, WAIT), "Next{Enter}")
        await waitFor(() =>
            expect(posted).toHaveBeenCalledWith("messages", { text: "Next", file_ids: [], mode: "queue" }),
        )
        await expect(await canvas.findByRole("list", { name: "Waiting messages" })).toBeVisible()
        await expect(waitingRow("Next")).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Send to queue" })).toBeVisible()
    },
})

export const TypingWhileSendIsPending = meta.story({
    ...usingSession(working, (msw) =>
        msw.use(
            http.post(`${SESSION_URL}/messages`, async () => {
                await delay(SLOW_REQUEST_MS)
            }),
        ),
    ),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const field = await canvas.findByRole("textbox", { name: "Message" }, WAIT)
        await userEvent.type(field, "First{Enter}")
        await userEvent.type(field, "Second")
        await waitFor(() => expect(posted).toHaveBeenCalledWith("messages", expect.objectContaining({ text: "First" })))
        await new Promise((resolve) => setTimeout(resolve, SLOW_REQUEST_MS * 2))
        await expect(field).toHaveValue("Second")
    },
})

export const FailedSendKeepsTheText = meta.story({
    ...usingSession(working, (msw) =>
        msw.use(http.post(`${SESSION_URL}/messages`, () => HttpResponse.json({ message: "No." }, { status: 500 }))),
    ),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const field = await canvas.findByRole("textbox", { name: "Message" }, WAIT)
        await userEvent.type(field, "Keep me{Enter}")
        await expect(await screen.findByText(/No\./)).toBeVisible()
        await waitFor(() => expect(field).toHaveValue("Keep me"))
    },
})

export const SteerFromSendMenu = meta.story({
    ...usingSession(working),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const field = await canvas.findByRole("textbox", { name: "Message" }, WAIT)
        await userEvent.type(field, "Use the staging database")
        await userEvent.pointer({ keys: "[MouseRight]", target: canvas.getByRole("button", { name: "Send to queue" }) })
        await userEvent.click(
            await within(await screen.findByRole("menu")).findByRole("menuitem", { name: /^Send as steer/ }),
        )
        await waitFor(() =>
            expect(posted).toHaveBeenCalledWith("messages", {
                text: "Use the staging database",
                file_ids: [],
                mode: "steer",
            }),
        )
        await expect(localStorage.getItem("session-send-mode")).toBe("steer")
        await waitFor(() => expect(field).toHaveValue(""))
        await userEvent.type(field, "And skip the seed step{Enter}")
        await waitFor(() =>
            expect(posted).toHaveBeenCalledWith("messages", {
                text: "And skip the seed step",
                file_ids: [],
                mode: "steer",
            }),
        )
        await waitFor(() => expect(canvas.getAllByText("Steering…")).toHaveLength(2))
    },
})

export const OtherModeOnce = meta.story({
    ...usingSession(working, () => localStorage.setItem("session-send-mode", "steer")),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await userEvent.type(await canvas.findByRole("textbox", { name: "Message" }, WAIT), "Just this once")
        await expect(canvas.getByRole("button", { name: /^Send as steer/ })).toBeVisible()
        await userEvent.keyboard("{Control>}{Shift>}{Enter}{/Shift}{/Control}")
        await waitFor(() =>
            expect(posted).toHaveBeenCalledWith("messages", { text: "Just this once", file_ids: [], mode: "queue" }),
        )
        await expect(localStorage.getItem("session-send-mode")).toBe("steer")
    },
})

export const IdleSendsPlain = meta.story({
    ...usingSession(sessionNamed("session-6")),
    render: sessionPage("session-6"),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await userEvent.type(await canvas.findByRole("textbox", { name: "Message" }, WAIT), "Go ahead")
        await userEvent.pointer({ keys: "[MouseRight]", target: canvas.getByRole("button", { name: "Send" }) })
        await expect(screen.queryByRole("menu")).toBeNull()
        await userEvent.click(canvas.getByRole("button", { name: "Send" }))
        await waitFor(() => expect(posted).toHaveBeenCalledWith("messages", { text: "Go ahead", file_ids: [] }))
    },
})

const HALF_TYPED = "half typed"

const startEditing = async ({ canvas, userEvent }: Pick<StoryContext, "canvas" | "userEvent">, text: string) => {
    await userEvent.type(await canvas.findByRole("textbox", { name: "Message" }, WAIT), HALF_TYPED)
    const row = (await canvas.findByText(text)).closest("li") as HTMLElement
    await userEvent.click(within(row).getByRole("button", { name: "Message actions" }))
    await userEvent.click(await screen.findByRole("menuitem", { name: /^Edit message/ }))
    await waitFor(() => expect(messageField(canvas)).toHaveValue(text))
    await expect(canvas.getByRole("button", { name: "Update message" })).toBeVisible()
    await expect(canvas.getByText("Editing below.")).toBeVisible()
}

export const EditWaitingMessage = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await startEditing(context, threeWaiting[0]?.text as string)
        await userEvent.clear(messageField(canvas))
        await userEvent.type(messageField(canvas), "Group the failures by region")
        await userEvent.click(canvas.getByRole("button", { name: "Update message" }))
        await waitFor(() =>
            expect(posted).toHaveBeenCalledWith("message:w-1", { text: "Group the failures by region", file_ids: [] }),
        )
        await waitFor(() => expect(messageField(canvas)).toHaveValue(HALF_TYPED))
        await expect(messageField(canvas)).toHaveFocus()
        await expect(await canvas.findByText("Group the failures by region")).toBeVisible()
        await expect(canvas.queryByRole("button", { name: "Update message" })).toBeNull()
    },
})

export const CancelEditing = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const text = threeWaiting[0]?.text as string
        await startEditing(context, text)
        await userEvent.click(canvas.getByRole("button", { name: "Cancel" }))
        await expect(messageField(canvas)).toHaveValue(HALF_TYPED)
        await expect(messageField(canvas)).toHaveFocus()
        await expect(canvas.queryByRole("button", { name: "Update message" })).toBeNull()

        const row = (await canvas.findByText(text)).closest("li") as HTMLElement
        await userEvent.click(within(row).getByRole("button", { name: "Message actions" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: /^Edit message/ }))
        await waitFor(() => expect(messageField(canvas)).toHaveValue(text))
        await userEvent.keyboard("{Escape}")
        await expect(messageField(canvas)).toHaveValue(HALF_TYPED)
        await expect(messageField(canvas)).toHaveFocus()
        await expect(posted).not.toHaveBeenCalledWith("message:w-1", expect.anything())
    },
})

const withShots = waitingEntry("w-files", "Compare these two shots.", 0, {
    attachments: [{ file_id: "file-shot", name: "safari-15.png", mime: "image/png", size_bytes: 3400 }],
})

const attachNotes = async ({
    canvas,
    canvasElement,
    userEvent,
}: Pick<StoryContext, "canvas" | "canvasElement" | "userEvent">) => {
    await userEvent.type(await canvas.findByRole("textbox", { name: "Message" }, WAIT), HALF_TYPED)
    await userEvent.upload(
        canvasElement.querySelector("input[type=file]") as HTMLInputElement,
        fileOf("notes.md", "text/markdown", 900),
    )
}

const editFirstRow = async ({ canvas, userEvent }: Pick<StoryContext, "canvas" | "userEvent">, text: string) => {
    const row = (await canvas.findByText(text)).closest("li") as HTMLElement
    await userEvent.click(within(row).getByRole("button", { name: "Message actions" }))
    await userEvent.click(await screen.findByRole("menuitem", { name: /^Edit message/ }))
    await waitFor(() => expect(messageField(canvas)).toHaveValue(text))
}

export const EditWithAttachments = meta.story({
    ...usingSession(workingWith(withShots), (msw) => msw.use(...mockUploads(posted))),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await attachNotes(context)
        await expect(await canvas.findByText("900 B")).toBeVisible()
        await editFirstRow(context, "Compare these two shots.")
        await expect(canvas.getByTitle("safari-15.png")).toBeVisible()
        await expect(canvas.queryByTitle("notes.md")).toBeNull()
        await userEvent.click(canvas.getByRole("button", { name: "Update message" }))
        await waitFor(() =>
            expect(posted).toHaveBeenCalledWith("message:w-files", {
                text: "Compare these two shots.",
                file_ids: ["file-shot"],
            }),
        )
        await waitFor(() => expect(messageField(canvas)).toHaveValue(HALF_TYPED))
        await expect(canvas.getByTitle("notes.md")).toBeVisible()
        await expect(canvas.queryByTitle("safari-15.png")).toBeNull()
    },
})

const uploadTakes = (ms: number) => [
    http.put(SIGNED_PUT_URL, async () => {
        posted("put", null)
        await delay(ms)
        return new HttpResponse(null)
    }),
    ...mockUploads(posted),
]

const puts = () => posted.mock.calls.filter(([name]) => name === "put")

export const EditShorterThanUpload = meta.story({
    ...usingSession(workingWith(withShots), (msw) => msw.use(...uploadTakes(SLOW_UPLOAD_MS))),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await attachNotes(context)
        await expect(await canvas.findByText(/Uploading…/)).toBeVisible()
        await editFirstRow(context, "Compare these two shots.")
        await userEvent.click(canvas.getByRole("button", { name: "Cancel" }))
        await expect(canvas.getByTitle("notes.md")).toBeVisible()
        await waitFor(() => expect(canvas.queryByText(/Uploading…/)).toBeNull(), WAIT)
        await expect(canvas.getByText("900 B")).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Send to queue" })).toBeEnabled()
        await expect(puts()).toHaveLength(1)
    },
})

export const EditOutlastsUpload = meta.story({
    ...usingSession(workingWith(withShots), (msw) => msw.use(...uploadTakes(SHORT_UPLOAD_MS))),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await attachNotes(context)
        await expect(await canvas.findByText(/Uploading…/)).toBeVisible()
        await editFirstRow(context, "Compare these two shots.")
        await new Promise((resolve) => setTimeout(resolve, SHORT_UPLOAD_MS * 2))
        await userEvent.click(canvas.getByRole("button", { name: "Cancel" }))
        await expect(canvas.getByTitle("notes.md")).toBeVisible()
        await expect(canvas.queryByText(/Uploading…/)).toBeNull()
        await expect(canvas.getByRole("button", { name: "Send to queue" })).toBeEnabled()
        await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
        await expect(puts()).toHaveLength(1)
    },
})

export const MessageTakenMeanwhile = meta.story({
    ...usingSession(workingWith(...threeWaiting), (msw) =>
        msw.use(
            http.patch("/api/workspaces/:slug/sessions/:session_id/messages/:entry_id", () =>
                HttpResponse.json({ message: "The agent already took this message." }, { status: CONFLICT }),
            ),
        ),
    ),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await startEditing(context, threeWaiting[0]?.text as string)
        await userEvent.type(messageField(canvas), " today")
        await userEvent.click(canvas.getByRole("button", { name: "Update message" }))
        await expect(await screen.findByText("The agent already took this message.")).toBeVisible()
        await waitFor(() => expect(messageField(canvas)).toHaveValue(`${threeWaiting[0]?.text} today\n\n${HALF_TYPED}`))
        await expect(canvas.queryByRole("button", { name: "Update message" })).toBeNull()
    },
})

const otherSession: SessionDetail = { ...working, session_id: "session-other", title: "Another session" }

const editingHistory: { current?: RouterHistory } = {}

export const EditingEndsOnSessionSwitch = meta.story({
    render: () => (
        <AppAt
            to={Route.to}
            params={{ workspace: "acme", session_id: "session-1" }}
            user={sampleUser}
            historyRef={editingHistory}
        />
    ),
    beforeEach({ msw }) {
        msw.use(
            http.get(SESSION_URL, ({ params }) =>
                HttpResponse.json(params.session_id === "session-other" ? otherSession : workingWith(...threeWaiting)),
            ),
            ...handlersFor(workingWith(...threeWaiting)),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas } = context
        await startEditing(context, threeWaiting[0]?.text as string)
        editingHistory.current?.push("/acme/sessions/session-other")
        await expect((await canvas.findAllByText("Another session", undefined, WAIT))[0]).toBeVisible()
        await expect(canvas.queryByRole("button", { name: "Update message" })).toBeNull()
        await expect(messageField(canvas)).toHaveValue("")
        await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
        await expect(screen.queryByText("The agent took this message while you edited it.")).toBeNull()
    },
})

export const MessageGoneOnUpdate = meta.story({
    ...usingSession(workingWith(...threeWaiting), (msw) =>
        msw.use(
            http.patch("/api/workspaces/:slug/sessions/:session_id/messages/:entry_id", () =>
                HttpResponse.json({ message: "That message no longer exists." }, { status: NOT_FOUND }),
            ),
        ),
    ),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await startEditing(context, threeWaiting[0]?.text as string)
        await userEvent.click(canvas.getByRole("button", { name: "Update message" }))
        await expect(await screen.findByText("That message no longer exists.")).toBeVisible()
        await waitFor(() => expect(messageField(canvas)).toHaveValue(`${threeWaiting[0]?.text}\n\n${HALF_TYPED}`))
        await expect(canvas.queryByRole("button", { name: "Update message" })).toBeNull()
    },
})

export const EditedRowLeaves = meta.story({
    ...usingSession(workingWith(...threeWaiting), (msw) => {
        liveChange.isTaken = false
        const taken = workingWith(
            ...threeWaiting.map((entry) => (entry.entry_id === "w-1" ? { ...entry, sent_at: entry.at } : entry)),
        )
        msw.use(
            http.get("/api/workspaces/:slug/sessions/:session_id", () =>
                HttpResponse.json(liveChange.isTaken ? taken : workingWith(...threeWaiting)),
            ),
        )
    }),
    play: async (context) => {
        await settled(context)
        const { canvas } = context
        await startEditing(context, threeWaiting[0]?.text as string)
        liveChange.isTaken = true
        focusManager.setFocused(false)
        focusManager.setFocused(true)
        await expect(await screen.findByText("The agent took this message while you edited it.")).toBeVisible()
        await waitFor(() => expect(messageField(canvas)).toHaveValue(`${threeWaiting[0]?.text}\n\n${HALF_TYPED}`))
        await expect(canvas.queryByRole("button", { name: "Update message" })).toBeNull()
    },
})

const menuTitlesOf = async (row: HTMLElement, userEvent: StoryContext["userEvent"]) => {
    await userEvent.click(within(row).getByRole("button", { name: "Message actions" }))
    const menu = within(await screen.findByRole("menu"))
    const titles = menu.getAllByRole("menuitem").map((item) => item.textContent?.replace(/(Ctrl|Alt|⌘|⌥|⌃).*$/, ""))
    await userEvent.keyboard("{Escape}")
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull())
    return titles
}

export const OtherRowsKeepTheirActionsWhileEditing = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
    play: async (context) => {
        await settled(context)
        const { canvasElement, userEvent } = context
        await startEditing(context, threeWaiting[1]?.text as string)
        await expect(await menuTitlesOf(canvasElementRow(canvasElement, "w-2"), userEvent)).toEqual([
            "Move message up",
            "Move message down",
        ])
        await expect(await menuTitlesOf(canvasElementRow(canvasElement, "w-1"), userEvent)).toEqual([
            "Steer now",
            "Move message down",
            "Remove message",
        ])
        await expect(await menuTitlesOf(canvasElementRow(canvasElement, "w-3"), userEvent)).toEqual([
            "Steer now",
            "Move message up",
            "Remove message",
        ])
    },
})

export const EditedOnlyMessageHasNoMenu = meta.story({
    ...usingSession(workingWith(threeWaiting[0] as PromptEntry)),
    play: async (context) => {
        await settled(context)
        const { canvas, canvasElement } = context
        await canvas.findByRole("list", { name: "Waiting messages" })
        await expect(
            within(canvasElementRow(canvasElement, "w-1")).getByRole("button", { name: "Message actions" }),
        ).toBeVisible()
        await startEditing(context, threeWaiting[0]?.text as string)
        await expect(
            within(canvasElementRow(canvasElement, "w-1")).queryByRole("button", { name: "Message actions" }),
        ).toBeNull()
        await expect(canvas.getByText("Editing below.")).toBeVisible()
    },
})

export const NoSendMenuWhileEditing = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await startEditing(context, threeWaiting[0]?.text as string)
        await userEvent.pointer({
            keys: "[MouseRight]",
            target: canvas.getByRole("button", { name: "Update message" }),
        })
        await expect(screen.queryByRole("menu")).toBeNull()
        await userEvent.keyboard("{Control>}{Shift>}{Enter}{/Shift}{/Control}")
        await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
        await expect(posted).not.toHaveBeenCalledWith("message:w-1", expect.anything())
        await userEvent.keyboard("{Control>}k{/Control}")
        const palette = await screen.findByRole("combobox")
        await userEvent.type(palette, "cancel")
        await expect(await screen.findByText("Cancel editing")).toBeVisible()
        await userEvent.clear(palette)
        await userEvent.type(palette, "send")
        await expect(screen.queryByText("Send as steer")).toBeNull()
        await expect(screen.queryByText("Send to queue")).toBeNull()
        await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
        await expect(posted).not.toHaveBeenCalledWith("messages", expect.anything())
    },
})

export const WorkingAfterSteer = meta.story({
    ...usingSession(
        workingWith({
            ...template,
            entry_id: "steered",
            text: "Use the staging database.",
            steer: "requested",
            is_queued: false,
            at: new Date(Date.now() - 30_000).toISOString(),
            sent_at: new Date().toISOString(),
        }),
    ),
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText(/^Working for/, undefined, WAIT)).toBeVisible()
        await expect(context.canvas.queryByText(/No answer/)).toBeNull()
    },
})

export const RowCommands = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
    play: async (context) => {
        await settled(context)
        const { canvas, canvasElement, userEvent } = context
        await canvas.findByRole("list", { name: "Waiting messages" })
        const row = (id: string) => canvasElementRow(canvasElement, id)
        const order = () =>
            [...canvasElement.querySelectorAll("[data-message-id]")].map((element) =>
                element.getAttribute("data-message-id"),
            )
        row("w-2").focus()

        await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}")
        await waitFor(() => expect(posted).toHaveBeenCalledWith("message:w-2", { position: 0 }))
        await waitFor(() => expect(order()).toEqual(["w-2", "w-1", "w-3"]))
        await expect(row("w-2")).toHaveFocus()

        await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}")
        await waitFor(() => expect(posted).toHaveBeenCalledWith("message:w-2", { position: 1 }))
        await waitFor(() => expect(order()).toEqual(["w-1", "w-2", "w-3"]))
        await expect(row("w-2")).toHaveFocus()

        await userEvent.keyboard("{Control>}{Backspace}{/Control}")
        await waitFor(() => expect(posted).toHaveBeenCalledWith("remove:w-2", null))
        await waitFor(() => expect(order()).toEqual(["w-1", "w-3"]))
        await expect(row("w-3")).toHaveFocus()
    },
})

export const MoveBackAfterMoveDown = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
    play: async (context) => {
        await settled(context)
        const { canvas, canvasElement, userEvent } = context
        await canvas.findByRole("list", { name: "Waiting messages" })
        canvasElementRow(canvasElement, "w-1").focus()

        await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}")
        await waitFor(() => expect(posted).toHaveBeenCalledWith("message:w-1", { position: 1 }))
        await waitFor(() => expect(canvasElementRow(canvasElement, "w-1")).toHaveFocus())

        await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}")
        await waitFor(() => expect(posted).toHaveBeenCalledWith("message:w-1", { position: 0 }))
    },
})

export const SendHotkeyFollowsPickedMode = meta.story({
    ...usingSession(working),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const field = await canvas.findByRole("textbox", { name: "Message" }, WAIT)
        await userEvent.type(field, "First")
        await userEvent.pointer({ keys: "[MouseRight]", target: canvas.getByRole("button", { name: "Send to queue" }) })
        await userEvent.click(
            await within(await screen.findByRole("menu")).findByRole("menuitem", { name: /^Send as steer/ }),
        )
        await waitFor(() => expect(field).toHaveValue(""))
        await userEvent.type(field, "Second")
        await userEvent.keyboard("{Control>}{Shift>}{Enter}{/Shift}{/Control}")
        await waitFor(() =>
            expect(posted).toHaveBeenCalledWith("messages", { text: "Second", file_ids: [], mode: "queue" }),
        )
    },
})

const idleWorking: SessionDetail = { ...working, status: "idle" }

export const SendHotkeyWhenSessionTurnsRunning = meta.story({
    ...usingSession(idleWorking, (msw) => {
        liveChange.isRunning = false
        msw.use(http.get(SESSION_URL, () => HttpResponse.json(liveChange.isRunning ? working : idleWorking)))
    }),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await userEvent.type(await canvas.findByRole("textbox", { name: "Message" }, WAIT), "Queued by key")
        await expect(screen.queryByRole("button", { name: "Send to queue" })).toBeNull()
        liveChange.isRunning = true
        focusManager.setFocused(false)
        focusManager.setFocused(true)
        await expect(await canvas.findByRole("button", { name: "Send to queue" }, WAIT)).toBeVisible()
        await userEvent.keyboard("{Control>}{Shift>}{Enter}{/Shift}{/Control}")
        await waitFor(() =>
            expect(posted).toHaveBeenCalledWith("messages", { text: "Queued by key", file_ids: [], mode: "steer" }),
        )
    },
})

export const SlowRemoveKeepsFocusWhereTheUserPut = meta.story({
    ...usingSession(workingWith(...threeWaiting), (msw) =>
        msw.use(
            http.delete("/api/workspaces/:slug/sessions/:session_id/messages/:entry_id", async () => {
                await delay(SLOW_REQUEST_MS)
            }),
        ),
    ),
    play: async (context) => {
        await settled(context)
        const { canvas, canvasElement, userEvent } = context
        await canvas.findByRole("list", { name: "Waiting messages" })
        canvasElementRow(canvasElement, "w-1").focus()
        await userEvent.keyboard("{Control>}{Backspace}{/Control}")
        await userEvent.click(messageField(canvas))
        await waitFor(() => expect(canvasElementRow(canvasElement, "w-1")).toBeNull())
        await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
        await expect(messageField(canvas)).toHaveFocus()
    },
})

export const MoveIgnoredWhileOneIsPending = meta.story({
    ...usingSession(workingWith(...threeWaiting), (msw) =>
        msw.use(
            http.patch("/api/workspaces/:slug/sessions/:session_id/messages/:entry_id", async () => {
                await delay(SLOW_REQUEST_MS)
            }),
        ),
    ),
    play: async (context) => {
        await settled(context)
        const { canvas, canvasElement, userEvent } = context
        await canvas.findByRole("list", { name: "Waiting messages" })
        canvasElementRow(canvasElement, "w-1").focus()
        await userEvent.keyboard("{Alt>}{ArrowDown}{ArrowDown}{/Alt}")
        await waitFor(() => expect(canvasElementRow(canvasElement, "w-2")).toBeVisible())
        await new Promise((resolve) => setTimeout(resolve, SLOW_REQUEST_MS * 2))
        await expect(posted.mock.calls.filter(([name]) => name === "message:w-1")).toEqual([
            ["message:w-1", { position: 1 }],
        ])
    },
})

export const FocusedRowCommandsInPaletteAndSheet = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
    play: async (context) => {
        await settled(context)
        const { canvas, canvasElement, userEvent } = context
        await canvas.findByRole("list", { name: "Waiting messages" })
        canvasElementRow(canvasElement, "w-2").focus()

        await userEvent.keyboard("{Control>}k{/Control}")
        const palette = await screen.findByRole("combobox")
        for (const title of ["Steer now", "Edit message", "Move message up", "Move message down", "Remove message"])
            await expect(await screen.findByText(title)).toBeVisible()
        await userEvent.type(palette, "move message down")
        await userEvent.keyboard("{Enter}")
        await waitFor(() => expect(posted).toHaveBeenCalledWith("message:w-2", { position: 2 }))
        await waitFor(() => expect(canvasElementRow(canvasElement, "w-2")).toHaveFocus())

        await userEvent.keyboard("?")
        const sheet = within(await screen.findByRole("dialog", { name: "Keyboard shortcuts" }))
        for (const title of ["Steer now", "Edit message", "Move message up", "Remove message"])
            await expect(await sheet.findByText(title)).toBeVisible()
    },
})

export const RemoveFromMenuFocusesNextRow = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
    play: async (context) => {
        await settled(context)
        const { canvas, canvasElement, userEvent } = context
        await canvas.findByRole("list", { name: "Waiting messages" })
        await userEvent.click(
            within(canvasElementRow(canvasElement, "w-1")).getByRole("button", { name: "Message actions" }),
        )
        await userEvent.click(await screen.findByRole("menuitem", { name: /^Remove message/ }))
        await waitFor(() => expect(posted).toHaveBeenCalledWith("remove:w-1", null))
        await waitFor(() => expect(canvasElementRow(canvasElement, "w-2")).toHaveFocus())
    },
})

export const RemoveFromPaletteFocusesNextRow = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
    play: async (context) => {
        await settled(context)
        const { canvas, canvasElement, userEvent } = context
        await canvas.findByRole("list", { name: "Waiting messages" })
        canvasElementRow(canvasElement, "w-1").focus()
        await userEvent.keyboard("{Control>}k{/Control}")
        await userEvent.type(await screen.findByRole("combobox"), "remove message")
        await userEvent.keyboard("{Enter}")
        await waitFor(() => expect(posted).toHaveBeenCalledWith("remove:w-1", null))
        await waitFor(() => expect(canvasElementRow(canvasElement, "w-2")).toHaveFocus())
    },
})

export const RemoveFocusesNextRowWhenTheListUpdatesFirst = meta.story({
    ...usingSession(workingWith(...threeWaiting), (msw) => {
        liveChange.isTaken = false
        msw.use(
            http.get(SESSION_URL, () =>
                HttpResponse.json(workingWith(...(liveChange.isTaken ? threeWaiting.slice(1) : threeWaiting))),
            ),
            http.delete(`${SESSION_URL}/messages/:entry_id`, async () => {
                liveChange.isTaken = true
                focusManager.setFocused(false)
                focusManager.setFocused(true)
                await delay(SLOW_REQUEST_MS)
                return new HttpResponse(null, { status: 204 })
            }),
        )
    }),
    play: async (context) => {
        await settled(context)
        const { canvas, canvasElement, userEvent } = context
        await canvas.findByRole("list", { name: "Waiting messages" })
        canvasElementRow(canvasElement, "w-1").focus()
        await userEvent.keyboard("{Control>}{Backspace}{/Control}")
        await waitFor(() => expect(canvasElementRow(canvasElement, "w-1")).toBeNull())
        await waitFor(() => expect(canvasElementRow(canvasElement, "w-2")).toHaveFocus())
    },
})

export const MoveAndRemoveOffline = meta.story({
    ...usingSession(workingWith(...threeWaiting), (msw) =>
        msw.use(
            http.patch(`${SESSION_URL}/messages/:entry_id`, () => HttpResponse.error()),
            http.delete(`${SESSION_URL}/messages/:entry_id`, () => HttpResponse.error()),
        ),
    ),
    afterEach: () => onlineManager.setOnline(true),
    play: async (context) => {
        await settled(context)
        const { canvas, canvasElement, userEvent } = context
        await canvas.findByRole("list", { name: "Waiting messages" })
        onlineManager.setOnline(false)
        canvasElementRow(canvasElement, "w-2").focus()
        await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}")
        await expect(await screen.findByText("Could not reach the server. Try again.")).toBeVisible()
        await userEvent.keyboard("{Control>}{Backspace}{/Control}")
        await waitFor(() => expect(screen.getAllByText("Could not reach the server. Try again.")).toHaveLength(2))
        await expect(posted).not.toHaveBeenCalledWith("message:w-2", expect.anything())
        await expect(canvas.getByText("Then list the three biggest merchants.")).toBeVisible()
    },
})

export const SteerNow = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
    play: async (context) => {
        await settled(context)
        const { canvas, canvasElement, userEvent } = context
        await canvas.findByRole("list", { name: "Waiting messages" })
        canvasElementRow(canvasElement, "w-2").focus()
        await userEvent.keyboard("{Control>}{Enter}{/Control}")
        await waitFor(() => expect(posted).toHaveBeenCalledWith("steer:w-2", null))
        await expect(await canvas.findByText("Steering…")).toBeVisible()
        await waitFor(() => expect(canvasElementRow(canvasElement, "w-3")).toHaveFocus())

        canvasElementRow(canvasElement, "w-3").focus()
        await userEvent.keyboard("{Control>}{Enter}{/Control}")
        await waitFor(() => expect(posted).toHaveBeenCalledWith("steer:w-3", null))
        await waitFor(() => expect(messageField(canvas)).toHaveFocus())
    },
})

export const MessageActionFails = meta.story({
    ...usingSession(workingWith(...threeWaiting), (msw) =>
        msw.use(
            http.delete("/api/workspaces/:slug/sessions/:session_id/messages/:entry_id", () =>
                HttpResponse.json({ message: "The agent already took this message." }, { status: CONFLICT }),
            ),
        ),
    ),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await canvas.findByRole("list", { name: "Waiting messages" })
        canvasElementRow(context.canvasElement, "w-1").focus()
        await userEvent.keyboard("{Control>}{Backspace}{/Control}")
        await expect(await screen.findByText("The agent already took this message.")).toBeVisible()
        await expect(canvas.getByText("Group the failures by country.")).toBeVisible()
    },
})

const distanceFromBottom = (scroller: HTMLElement) => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight

export const WaitingStripKeepsTimelinePinned = meta.story({
    ...usingSession(working),
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const scroller = (await canvas.findByRole("log", undefined, WAIT)).parentElement as HTMLElement
        await waitFor(() => expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(AT_BOTTOM_TOLERANCE_PX))
        await userEvent.type(messageField(canvas), "First{Enter}")
        await canvas.findByRole("list", { name: "Waiting messages" })
        await userEvent.type(messageField(canvas), "Second{Enter}")
        await expect(await canvas.findByText("Second")).toBeVisible()
        await waitFor(() => expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(AT_BOTTOM_TOLERANCE_PX))
    },
})

export const WaitingStripKeepsTimelinePinnedMobile = meta.story({
    ...WaitingStripKeepsTimelinePinned.input,
    globals: MOBILE,
})

export const MessagesWaiting = meta.story({
    ...usingSession(
        workingWith(
            waitingEntry("w-steer", "Use the staging database.", 0, { steer: "requested" }),
            waitingEntry("w-refused", "Check the retry path.", 1, { steer: "refused" }),
            ...threeWaiting.map((entry) => ({ ...entry, queue_position: entry.queue_position + 2 })),
        ),
    ),
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Steering…", undefined, WAIT)).toBeVisible()
        await expect(context.canvas.getByText("Could not steer. It stays in the queue.")).toBeVisible()
    },
})

export const StripAlignsWithTimeline = meta.story({
    ...MessagesWaiting.input,
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Steering…", undefined, WAIT)).toBeVisible()
        const timelineRight = context.canvas.getByRole("log").getBoundingClientRect().right
        const waitingBubble = context.canvas
            .getByText("Use the staging database.")
            .closest("[data-slot=bubble-content]") as HTMLElement
        await expect(Math.abs(waitingBubble.getBoundingClientRect().right - timelineRight)).toBeLessThanOrEqual(
            EDGE_TOLERANCE_PX,
        )
    },
})

export const StripAlignsWithTimelineMobile = meta.story({ ...StripAlignsWithTimeline.input, globals: MOBILE })

export const MessagesWaitingDark = meta.story({ ...MessagesWaiting.input, globals: { theme: "dark" } })

export const MessagesWaitingMobile = meta.story({ ...MessagesWaiting.input, globals: MOBILE })

const heldStop: SessionEntry = {
    kind: "stop",
    entry_id: "e-held-stop",
    by: { user_id: "user-1", name: "Sample User" },
    holds_queue: true,
    is_pending: false,
    at: "2026-01-01T00:00:00Z",
    sent_at: "2026-01-01T00:00:00Z",
}

const heldSession = { ...workingWith(heldStop, ...threeWaiting), status: "idle" as const }

export const HeldQueue = meta.story({
    ...usingSession(heldSession),
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Held after the stop.", undefined, WAIT)).toBeVisible()
        await context.userEvent.click(context.canvas.getByRole("button", { name: "Send waiting messages" }))
        await waitFor(() => expect(posted).toHaveBeenCalledWith("release", null))
        await waitFor(() => expect(context.canvas.queryByText("Held after the stop.")).toBeNull(), WAIT)
    },
})

export const HeldQueueReleasedFromTheCommandMenu = meta.story({
    ...usingSession(heldSession),
    play: async (context) => {
        await settled(context)
        await context.canvas.findByText("Held after the stop.", undefined, WAIT)
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.type(await screen.findByRole("combobox"), "send waiting")
        await context.userEvent.keyboard("{Enter}")
        await waitFor(() => expect(posted).toHaveBeenCalledWith("release", null))
    },
})

export const HeldQueueReleaseFails = meta.story({
    ...usingSession(heldSession, (msw) =>
        msw.use(
            http.post(`${SESSION_URL}/release`, () =>
                HttpResponse.json({ message: "The session is closed." }, { status: CONFLICT }),
            ),
        ),
    ),
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(
            await context.canvas.findByRole("button", { name: "Send waiting messages" }, WAIT),
        )
        await expect(await screen.findByText("The session is closed.")).toBeVisible()
        await expect(context.canvas.getByText("Held after the stop.")).toBeVisible()
    },
})

export const HeldQueueReleaseFailsFromTheCommandMenu = meta.story({
    ...usingSession(heldSession, (msw) =>
        msw.use(
            http.post(`${SESSION_URL}/release`, () =>
                HttpResponse.json({ message: "The session is closed." }, { status: CONFLICT }),
            ),
        ),
    ),
    play: async (context) => {
        await settled(context)
        await context.canvas.findByText("Held after the stop.", undefined, WAIT)
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.type(await screen.findByRole("combobox"), "send waiting")
        await context.userEvent.keyboard("{Enter}")
        await expect(await screen.findByText("The session is closed.")).toBeVisible()
    },
})

export const ClosedHeldQueue = meta.story({
    ...usingSession({ ...heldSession, status: "closed" }),
    play: async (context) => {
        await settled(context)
        await context.canvas.findByRole("list", { name: "Waiting messages" }, WAIT)
        await expect(context.canvas.queryByText("Held after the stop.")).toBeNull()
        await expect(context.canvas.queryByRole("button", { name: "Send waiting messages" })).toBeNull()
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.type(await screen.findByRole("combobox"), "send waiting")
        await expect(screen.queryByText("Send waiting messages")).toBeNull()
    },
})

export const StopAgainOnTheNextTurn = meta.story({
    ...usingSession(working, (msw) => {
        liveChange.isRunning = true
        msw.use(http.get(SESSION_URL, () => HttpResponse.json(liveChange.isRunning ? working : idleWorking)))
    }),
    play: async (context) => {
        await settled(context)
        const refetch = () => {
            focusManager.setFocused(false)
            focusManager.setFocused(true)
        }
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Stop" }, WAIT))
        await expect(await context.canvas.findByRole("button", { name: "Stopping…" })).toBeDisabled()
        liveChange.isRunning = false
        await waitFor(() => {
            refetch()
            expect(context.canvas.queryByRole("button", { name: "Stopping…" })).toBeNull()
        }, WAIT)
        liveChange.isRunning = true
        await waitFor(() => {
            refetch()
            expect(context.canvas.getByRole("button", { name: "Stop" })).toBeEnabled()
        }, WAIT)
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.type(await screen.findByRole("combobox"), "stop")
        await expect(await screen.findByText("Stop session")).toBeVisible()
    },
})
