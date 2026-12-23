import { focusManager, onlineManager } from "@tanstack/react-query"
import type { RouterHistory } from "@tanstack/react-router"
import { delay, HttpResponse, http, type RequestHandler } from "msw"
import { fn } from "storybook/test"
import { Route } from "@/routes/$workspace/sessions.$session_id"
import { sampleUser } from "@/test/sample-data"
import { AppAt, ScreenAt, screen as screenParameters } from "@/test/screen-story"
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

const SESSION_URL = "/api/workspaces/:slug/sessions/:session_id"
const MOBILE = { viewport: { value: "mobile1", isRotated: false } }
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

export const Default = meta.story({})

export const Asking = meta.story({
    render: sessionPage("session-2"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(sessionNamed("session-2")))
    },
})

export const Codex = meta.story({
    render: sessionPage("session-3"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(sessionNamed("session-3")))
    },
})

const onlineQueued: SessionDetail = { ...sessionNamed("session-3"), runner: sessionNamed("session-1").runner }

export const WaitingMessage = meta.story({
    render: sessionPage("session-3"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(onlineQueued))
    },
})

const offlineAsking: SessionDetail = { ...sessionNamed("session-2"), runner: sessionNamed("session-3").runner }

export const RunnerOffline = meta.story({
    render: sessionPage("session-2"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(offlineAsking))
    },
})

const offlineRunning: SessionDetail = { ...sessionNamed("session-1"), runner: offlineAsking.runner }

export const RunnerOfflineWhileRunning = meta.story({
    render: sessionPage("session-1"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(offlineRunning))
    },
})

export const UsageLimit = meta.story({
    render: sessionPage("session-4"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(sessionNamed("session-4")))
    },
})

export const Closed = meta.story({
    render: sessionPage("session-7"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(sessionNamed("session-7")))
    },
})

export const ClosedRunnerDeleted = meta.story({
    render: sessionPage("session-9"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(sampleRunnerDeletedSession))
    },
})

const waitingForRunner: SessionDetail = {
    ...sampleRunnerDeletedSession,
    status: "idle",
    entries: sampleRunnerDeletedSession.entries.map((entry) => ({ ...entry, is_queued: true, sent_at: null })),
}

export const WaitingForARunner = meta.story({
    render: sessionPage("session-9"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(waitingForRunner))
    },
})

export const ClosedWhileWaiting = meta.story({
    render: sessionPage("session-9"),
    beforeEach({ msw }) {
        msw.use(...handlersFor({ ...waitingForRunner, status: "closed" }))
    },
})

export const ClosedMembersDeleted = meta.story({
    render: sessionPage("session-10"),
    beforeEach({ msw }) {
        msw.use(...handlersFor(sampleDeletedMembersSession))
    },
})

export const InTheApp = meta.story({
    render: () => <AppAt to={Route.to} params={{ workspace: "acme", session_id: "session-1" }} user={sampleUser} />,
})

export const DetailsHidden = meta.story({
    render: () => <div className="@container/panel w-[1280px]">{sessionPage()()}</div>,
    beforeEach: () => localStorage.removeItem("session-aside.wide"),
})

export const Stop = meta.story({})

export const StopFromTheCommandMenu = meta.story({
    render: () => <AppAt to={Route.to} params={{ workspace: "acme", session_id: "session-1" }} user={sampleUser} />,
})

export const ChangeModel = meta.story({})

export const ChangeEffortFromThePalette = meta.story({
    render: () => <AppAt to={Route.to} params={{ workspace: "acme", session_id: "session-1" }} user={sampleUser} />,
})

export const SendWithFiles = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockUploads(posted))
    },
})

export const NotFound = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SESSION_URL, () => HttpResponse.json({ message: "Not found" }, { status: 404 })))
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SESSION_URL, async () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SESSION_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({
    globals: MOBILE,
    beforeEach: () => localStorage.removeItem("session-aside"),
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

export const QueueWhileWorking = meta.story({
    ...usingSession(working),
})

export const TypingWhileSendIsPending = meta.story({
    ...usingSession(working, (msw) =>
        msw.use(
            http.post(`${SESSION_URL}/messages`, async () => {
                await delay(SLOW_REQUEST_MS)
            }),
        ),
    ),
})

export const FailedSendKeepsTheText = meta.story({
    ...usingSession(working, (msw) =>
        msw.use(http.post(`${SESSION_URL}/messages`, () => HttpResponse.json({ message: "No." }, { status: 500 }))),
    ),
})

export const SteerFromSendMenu = meta.story({
    ...usingSession(working),
})

export const OtherModeOnce = meta.story({
    ...usingSession(working, () => localStorage.setItem("session-send-mode", "steer")),
})

export const IdleSendsPlain = meta.story({
    ...usingSession(sessionNamed("session-6")),
    render: sessionPage("session-6"),
})

export const EditWaitingMessage = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
})

export const CancelEditing = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
})

const withShots = waitingEntry("w-files", "Compare these two shots.", 0, {
    attachments: [{ file_id: "file-shot", name: "safari-15.png", mime: "image/png", size_bytes: 3400 }],
})

export const EditWithAttachments = meta.story({
    ...usingSession(workingWith(withShots), (msw) => msw.use(...mockUploads(posted))),
})

const uploadTakes = (ms: number) => [
    http.put(SIGNED_PUT_URL, async () => {
        posted("put", null)
        await delay(ms)
        return new HttpResponse(null)
    }),
    ...mockUploads(posted),
]

export const EditShorterThanUpload = meta.story({
    ...usingSession(workingWith(withShots), (msw) => msw.use(...uploadTakes(SLOW_UPLOAD_MS))),
})

export const EditOutlastsUpload = meta.story({
    ...usingSession(workingWith(withShots), (msw) => msw.use(...uploadTakes(SHORT_UPLOAD_MS))),
})

export const MessageTakenMeanwhile = meta.story({
    ...usingSession(workingWith(...threeWaiting), (msw) =>
        msw.use(
            http.patch("/api/workspaces/:slug/sessions/:session_id/messages/:entry_id", () =>
                HttpResponse.json({ message: "The agent already took this message." }, { status: CONFLICT }),
            ),
        ),
    ),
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
})

export const MessageGoneOnUpdate = meta.story({
    ...usingSession(workingWith(...threeWaiting), (msw) =>
        msw.use(
            http.patch("/api/workspaces/:slug/sessions/:session_id/messages/:entry_id", () =>
                HttpResponse.json({ message: "That message no longer exists." }, { status: NOT_FOUND }),
            ),
        ),
    ),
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
})

export const OtherRowsKeepTheirActionsWhileEditing = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
})

export const EditedOnlyMessageHasNoMenu = meta.story({
    ...usingSession(workingWith(threeWaiting[0] as PromptEntry)),
})

export const NoSendMenuWhileEditing = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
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
})

export const RowCommands = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
})

export const MoveBackAfterMoveDown = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
})

export const SendHotkeyFollowsPickedMode = meta.story({
    ...usingSession(working),
})

const idleWorking: SessionDetail = { ...working, status: "idle" }

export const SendHotkeyWhenSessionTurnsRunning = meta.story({
    ...usingSession(idleWorking, (msw) => {
        liveChange.isRunning = false
        msw.use(http.get(SESSION_URL, () => HttpResponse.json(liveChange.isRunning ? working : idleWorking)))
    }),
})

export const SlowRemoveKeepsFocusWhereTheUserPut = meta.story({
    ...usingSession(workingWith(...threeWaiting), (msw) =>
        msw.use(
            http.delete("/api/workspaces/:slug/sessions/:session_id/messages/:entry_id", async () => {
                await delay(SLOW_REQUEST_MS)
            }),
        ),
    ),
})

export const MoveIgnoredWhileOneIsPending = meta.story({
    ...usingSession(workingWith(...threeWaiting), (msw) =>
        msw.use(
            http.patch("/api/workspaces/:slug/sessions/:session_id/messages/:entry_id", async () => {
                await delay(SLOW_REQUEST_MS)
            }),
        ),
    ),
})

export const FocusedRowCommandsInPaletteAndSheet = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
})

export const RemoveFromMenuFocusesNextRow = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
})

export const RemoveFromPaletteFocusesNextRow = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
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
})

export const MoveAndRemoveOffline = meta.story({
    ...usingSession(workingWith(...threeWaiting), (msw) =>
        msw.use(
            http.patch(`${SESSION_URL}/messages/:entry_id`, () => HttpResponse.error()),
            http.delete(`${SESSION_URL}/messages/:entry_id`, () => HttpResponse.error()),
        ),
    ),
    afterEach: () => onlineManager.setOnline(true),
})

export const SteerNow = meta.story({
    ...usingSession(workingWith(...threeWaiting)),
})

export const MessageActionFails = meta.story({
    ...usingSession(workingWith(...threeWaiting), (msw) =>
        msw.use(
            http.delete("/api/workspaces/:slug/sessions/:session_id/messages/:entry_id", () =>
                HttpResponse.json({ message: "The agent already took this message." }, { status: CONFLICT }),
            ),
        ),
    ),
})

export const WaitingStripKeepsTimelinePinned = meta.story({
    ...usingSession(working),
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
})

export const StripAlignsWithTimeline = meta.story({
    ...MessagesWaiting.input,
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
})

export const HeldQueueReleasedFromTheCommandMenu = meta.story({
    ...usingSession(heldSession),
})

export const HeldQueueReleaseFails = meta.story({
    ...usingSession(heldSession, (msw) =>
        msw.use(
            http.post(`${SESSION_URL}/release`, () =>
                HttpResponse.json({ message: "The session is closed." }, { status: CONFLICT }),
            ),
        ),
    ),
})

export const HeldQueueReleaseFailsFromTheCommandMenu = meta.story({
    ...usingSession(heldSession, (msw) =>
        msw.use(
            http.post(`${SESSION_URL}/release`, () =>
                HttpResponse.json({ message: "The session is closed." }, { status: CONFLICT }),
            ),
        ),
    ),
})

export const ClosedHeldQueue = meta.story({
    ...usingSession({ ...heldSession, status: "closed" }),
})

export const StopAgainOnTheNextTurn = meta.story({
    ...usingSession(working, (msw) => {
        liveChange.isRunning = true
        msw.use(http.get(SESSION_URL, () => HttpResponse.json(liveChange.isRunning ? working : idleWorking)))
    }),
})
