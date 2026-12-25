import { delay, HttpResponse, http } from "msw"
import type { SessionDetail } from "@/features/sessions"
import { Route } from "@/routes/$workspace/assistant.$session_id"
import { sampleUser } from "@/test/sample-data"
import { AppAt, ScreenAt, screen as screenParameters } from "@/test/screen-story"
import { mockAgentChoices, mockSession, NOT_FOUND } from "@/test/session-handlers"
import { longThread, sessionNamed } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { AssistantChatPage } from "./AssistantChatPage"

const SESSION_URL = "/api/workspaces/:slug/sessions/:session_id"
const LONG_CHAT_ENTRIES = 60
const SERVER_ERROR = 500
const MOBILE = { viewport: { value: "mobile1", isRotated: false } }

const running = sessionNamed("session-1")
const runnerOffline = sessionNamed("session-3")
const closed = sessionNamed("session-7")
const longChat: SessionDetail = { ...running, entries: longThread(LONG_CHAT_ENTRIES) }

const handlersFor = (session: SessionDetail) => [...mockSession(session), ...mockAgentChoices()]

const meta = preview.meta({
    title: "Pages/Assistant/AssistantChat",
    component: AssistantChatPage,
    args: { workspace: "acme", sessionId: running.session_id },
    parameters: screenParameters,
    render: (args) => (
        <ScreenAt path={`/acme/assistant/${args.sessionId}`}>
            <AssistantChatPage {...args} />
        </ScreenAt>
    ),
    beforeEach({ msw }) {
        msw.use(...handlersFor(running))
    },
})

export const Running = meta.story({})

export const InTheApp = meta.story({
    render: () => (
        <AppAt to={Route.to} params={{ workspace: "acme", session_id: running.session_id }} user={sampleUser} />
    ),
})

export const RunnerOffline = meta.story({
    args: { sessionId: runnerOffline.session_id },
    beforeEach({ msw }) {
        msw.use(...handlersFor(runnerOffline))
    },
})

export const LongChat = meta.story({
    beforeEach({ msw }) {
        msw.use(...handlersFor(longChat))
    },
})

export const Closed = meta.story({
    args: { sessionId: closed.session_id },
    beforeEach({ msw }) {
        msw.use(...handlersFor(closed))
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SESSION_URL, async () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SESSION_URL, () => HttpResponse.json({ message: "Server error" }, { status: SERVER_ERROR })))
    },
})

export const NotFound = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SESSION_URL, () => HttpResponse.json({ message: "Not found" }, { status: NOT_FOUND })))
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({
    globals: MOBILE,
    beforeEach({ msw }) {
        msw.use(...handlersFor(longChat))
    },
})
