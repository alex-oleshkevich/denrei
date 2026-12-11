import { Toaster } from "@denrei/kit/components/ui/toast"
import type { RouterHistory } from "@tanstack/react-router"
import { HttpResponse, http } from "msw"
import { expect, fn, screen, waitFor } from "storybook/test"
import { Route } from "@/routes/$workspace/sessions.new"
import { sampleUser } from "@/test/sample-data"
import { AppAt, ScreenAt, screen as screenParameters, settled } from "@/test/screen-story"
import { mockAgentChoices, mockSessions } from "@/test/session-handlers"
import { sampleAgentChoices } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { NewSessionPage } from "./NewSessionPage"

const WAIT = { timeout: 5000 }
const NEW_SESSION_PATH = "/acme/sessions/new"
const SERVER_ERROR = 500
const MOBILE = { viewport: { value: "mobile1", isRotated: false } }

const history: { current?: RouterHistory } = {}
const posted = fn()
const [claude] = sampleAgentChoices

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

export const Default = meta.story({
    play: async (context) => {
        await settled(context)
        await expect(await screen.findByRole("heading", { name: "Start a session" }, WAIT)).toBeVisible()
        await expect(screen.getByText("New session")).toBeVisible()
        await expect(
            await screen.findByPlaceholderText("Describe a task for Claude Code…", undefined, WAIT),
        ).toBeVisible()
    },
})

export const StartsSession = meta.story({
    play: async (context) => {
        await settled(context)
        const task = await screen.findByPlaceholderText("Describe a task for Claude Code…", undefined, WAIT)
        await context.userEvent.type(task, "Fix the Safari login{Enter}")
        await waitFor(() =>
            expect(posted).toHaveBeenCalledWith("start", {
                text: "Fix the Safari login",
                file_ids: [],
                project_id: null,
                agent_id: claude?.user_id,
                model: null,
                effort: null,
            }),
        )
        await waitFor(() => expect(history.current?.location.pathname).toBe("/acme/sessions/session-new"))
    },
})

export const InTheApp = meta.story({
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} historyRef={history} user={sampleUser} />,
    play: async (context) => {
        await settled(context)
        const task = await screen.findByPlaceholderText("Describe a task for Claude Code…", undefined, WAIT)
        await expect(history.current?.location.pathname).toBe(NEW_SESSION_PATH)
        await context.userEvent.type(task, "Fix the Safari login{Enter}")
        await waitFor(() => expect(history.current?.location.pathname).toBe("/acme/sessions/session-new"))
    },
})

export const StartFails = meta.story({
    beforeEach({ msw }) {
        msw.use(http.post("/api/workspaces/:slug/sessions", () => HttpResponse.json({}, { status: SERVER_ERROR })))
    },
    play: async (context) => {
        await settled(context)
        const task = await screen.findByPlaceholderText("Describe a task for Claude Code…", undefined, WAIT)
        await context.userEvent.type(task, "Fix the Safari login{Enter}")
        await expect(await screen.findByText("Could not start the session. Try again.")).toBeVisible()
        await expect(task).toHaveValue("Fix the Safari login")
        await expect(history.current?.location.pathname).toBe(NEW_SESSION_PATH)
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: MOBILE })
