import { Toaster } from "@denrei/kit/components/ui/toast"
import type { RouterHistory } from "@tanstack/react-router"
import { HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import { Route } from "@/routes/$workspace/sessions.new"
import { sampleProjects, sampleUser } from "@/test/sample-data"
import { AppAt, ScreenAt, screen as screenParameters } from "@/test/screen-story"
import { mockAgentChoices, mockSessions } from "@/test/session-handlers"
import preview from "../../../.storybook/preview"
import { NewSessionPage } from "./NewSessionPage"

const NEW_SESSION_PATH = "/acme/sessions/new"
const UNPROCESSABLE = 422
const TOO_LONG = "The text must not be longer than 100,000 characters."
const MOBILE = { viewport: { value: "mobile1", isRotated: false } }

const history: { current?: RouterHistory } = {}
const posted = fn()

const meta = preview.meta({
    title: "Pages/Sessions/NewSession",
    component: NewSessionPage,
    args: { workspace: "acme" },
    parameters: screenParameters,
    render: (args) => (
        <Toaster>
            <ScreenAt path={NEW_SESSION_PATH} historyRef={history}>
                <NewSessionPage {...args} />
            </ScreenAt>
        </Toaster>
    ),
    beforeEach({ msw }) {
        posted.mockClear()
        msw.use(...mockSessions([], posted), ...mockAgentChoices())
    },
})

export const Default = meta.story({})

export const StartsSession = meta.story({})

export const InTheApp = meta.story({
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} historyRef={history} user={sampleUser} />,
})

export const InAProject = meta.story({
    render: () => (
        <AppAt
            to={Route.to}
            params={{ workspace: "acme" }}
            search={{ project: "MOB" }}
            historyRef={history}
            user={sampleUser}
        />
    ),
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/acme/projects", () => HttpResponse.json(sampleProjects)))
    },
})

export const StartFails = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.post("/api/workspaces/:slug/sessions", () =>
                HttpResponse.json({ message: "Invalid", errors: { text: [TOO_LONG] } }, { status: UNPROCESSABLE }),
            ),
        )
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: MOBILE })
