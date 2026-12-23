import { HttpResponse, http } from "msw"
import { type SessionDetail, SessionPage } from "@/features/sessions"
import { Route } from "@/routes/$workspace/assistant.$session_id"
import { sampleUser } from "@/test/sample-data"
import { AppAt, ScreenAt, screen as screenParameters } from "@/test/screen-story"
import { mockAgentChoices, mockSession } from "@/test/session-handlers"
import { longThread, sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"

const SESSION_URL = "/api/workspaces/:slug/sessions/:session_id"
const LONG_CHAT_ENTRIES = 60
const MOBILE = { viewport: { value: "mobile1", isRotated: false } }

const sessionNamed = (id: string) => sampleSessionDetails.find((session) => session.session_id === id) as SessionDetail
const running = sessionNamed("session-1")
const runnerOffline: SessionDetail = { ...running, runner: sessionNamed("session-3").runner }

const handlersFor = (session: SessionDetail) => [...mockSession(session), ...mockAgentChoices()]

const meta = preview.meta({
    title: "Pages/Assistant/AssistantChat",
    component: SessionPage,
    args: { workspace: "acme", sessionId: running.session_id, area: "assistant" },
    parameters: screenParameters,
    render: (args) => (
        <ScreenAt path={`/acme/assistant/${args.sessionId}`}>
            <SessionPage {...args} />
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
    beforeEach({ msw }) {
        msw.use(...handlersFor(runnerOffline))
    },
})

export const LongChat = meta.story({
    beforeEach({ msw }) {
        msw.use(...handlersFor({ ...running, entries: longThread(LONG_CHAT_ENTRIES) }))
    },
})

export const NotFound = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SESSION_URL, () => HttpResponse.json({ message: "Not found" }, { status: 404 })))
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: MOBILE })
