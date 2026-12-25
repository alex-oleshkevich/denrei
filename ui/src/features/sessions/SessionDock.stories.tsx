import { Link } from "@tanstack/react-router"
import { delay, http } from "msw"
import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import { KeyboardHost } from "@/test/keyboard-host"
import { CONFLICT, mockUploads } from "@/test/session-handlers"
import { sampleAgentChoices, sessionNamed } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionDock } from "./SessionDock"
import { type PromptEntry, type RunnerChoice, type SessionDetail, waitingMessages } from "./sessions-data"

const runnerChoiceOf = (session: SessionDetail): RunnerChoice | undefined => {
    const runner = sampleAgentChoices.find((agent) => agent.user_id === session.agent?.user_id)?.runner
    return runner && runner.runner_id === session.runner?.runner_id ? runner : undefined
}
const posted = fn()

const running = sessionNamed("session-1")
const waiting = waitingMessages(sessionNamed("session-3").entries)[0] as PromptEntry
const withWaiting: SessionDetail = { ...running, entries: [...running.entries, waiting] }
const takenWhileEditing = () => Promise.reject(new ApiError(CONFLICT, "The agent already took this message.", {}, null))

const meta = preview.meta({
    title: "Blocks/Sessions/SessionDock",
    component: SessionDock,
    tags: ["autodocs"],
    args: {
        session: sessionNamed("session-6"),
        workspace: "acme",
        newSession: {
            label: "New session",
            render: <Link to="/$workspace/sessions/new" params={{ workspace: "acme" }} />,
        },
        runnerChoice: runnerChoiceOf(sessionNamed("session-6")),
        editing: undefined,
        onSend: fn(async () => undefined),
        onUpdate: fn(async () => undefined),
        onEditEnd: fn(),
        onSetOptions: fn(),
    },
    beforeEach({ msw }) {
        posted.mockClear()
        localStorage.removeItem("session-send-mode")
        msw.use(...mockUploads(posted, "broken.png"))
    },
    decorators: [
        (Story) => (
            <div className="@container/panel mx-auto w-full max-w-doc">
                <Story />
            </div>
        ),
    ],
})

export const Idle = meta.story({})

export const SendFails = meta.story({
    args: { onSend: fn(() => Promise.reject(new Error("failed"))) },
})

export const Running = meta.story({
    args: { session: sessionNamed("session-1"), runnerChoice: runnerChoiceOf(sessionNamed("session-1")) },
})

export const RunningSendsToQueue = meta.story({
    args: { session: running, runnerChoice: runnerChoiceOf(running) },
})

export const SendMenuPicksSteer = meta.story({
    args: { session: running, runnerChoice: runnerChoiceOf(running) },
})

export const OtherModeOnce = meta.story({
    decorators: [
        (Story) => (
            <>
                <KeyboardHost />
                <Story />
            </>
        ),
    ],
    args: { session: running, runnerChoice: runnerChoiceOf(running) },
    beforeEach: () => localStorage.setItem("session-send-mode", "steer"),
})

export const IdleHasNoSendMenu = meta.story({})

export const EditingWaitingMessage = meta.story({
    args: { session: withWaiting, runnerChoice: runnerChoiceOf(running), editing: waiting },
})

export const CancelEditing = meta.story({
    args: { session: withWaiting, runnerChoice: runnerChoiceOf(running), editing: waiting },
})

export const NoSendMenuWhileEditing = meta.story({
    args: { session: withWaiting, runnerChoice: runnerChoiceOf(running), editing: waiting },
})

export const UpdateRejected = meta.story({
    args: {
        session: withWaiting,
        runnerChoice: runnerChoiceOf(running),
        editing: waiting,
        onUpdate: fn(takenWhileEditing),
    },
})

export const RunnerOfflineHasNoSendMenu = meta.story({
    args: { session: { ...running, runner: sessionNamed("session-3").runner }, runnerChoice: undefined },
})

export const Asking = meta.story({
    args: { session: sessionNamed("session-2"), runnerChoice: runnerChoiceOf(sessionNamed("session-2")) },
})

export const RunnerOffline = meta.story({
    args: { session: sessionNamed("session-3"), runnerChoice: runnerChoiceOf(sessionNamed("session-3")) },
})

export const ChangeModel = meta.story({})

export const Closed = meta.story({
    args: { session: sessionNamed("session-7"), runnerChoice: undefined },
})

export const LongText = meta.story({})

export const SlashMenu = meta.story({
    decorators: [
        (Story) => (
            <div className="pt-24">
                <Story />
            </div>
        ),
    ],
})

export const SlashSelect = meta.story({})

export const WithAttachments = meta.story({})

export const SendWithAttachments = meta.story({})

export const Uploading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.post("/api/workspaces/:slug/uploads", () => delay("infinite")))
    },
})

export const AttachmentProblems = meta.story({})

export const SendBlockedByAttachmentProblem = meta.story({})

export const TooManyAttachments = meta.story({})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const MobileRunningStopsInPlaceOfSend = meta.story({
    args: { session: sessionNamed("session-1"), runnerChoice: runnerChoiceOf(sessionNamed("session-1")) },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
