import { Toaster } from "@denrei/kit/components/ui/toast"
import type { RouterHistory } from "@tanstack/react-router"
import { HttpResponse, http } from "msw"
import { expect, fn, screen, waitFor } from "storybook/test"
import { Route } from "@/routes/$workspace/sessions.new"
import { sampleProjects, sampleUser } from "@/test/sample-data"
import { AppAt, ScreenAt, screen as screenParameters, settled } from "@/test/screen-story"
import { mockAgentChoices, mockSessions } from "@/test/session-handlers"
import { sampleAgentChoices } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { NewSessionPage } from "./NewSessionPage"

const WAIT = { timeout: 5000 }
const NEW_SESSION_PATH = "/acme/sessions/new"
const UNPROCESSABLE = 422
const TOO_LONG = "The text must not be longer than 100,000 characters."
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
        const task = await screen.findByPlaceholderText("Describe a task for Claude Code…", undefined, WAIT)
        await expect(task).toBeVisible()
        await waitFor(() => expect(task).toHaveFocus())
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
    play: async (context) => {
        await settled(context)
        await expect(await screen.findByRole("link", { name: "Mobile app" }, WAIT)).toBeVisible()
        await expect(
            screen.getAllByRole("link", { name: "Sessions" }).map((link) => link.getAttribute("href")),
        ).toContain("/acme/projects/MOB/sessions")
        const task = await screen.findByPlaceholderText("Describe a task for Claude Code…", undefined, WAIT)
        await context.userEvent.type(task, "Fix the Safari login{Enter}")
        await waitFor(() =>
            expect(posted).toHaveBeenCalledWith(
                "start",
                expect.objectContaining({
                    project_id: sampleProjects.find((project) => project.key === "MOB")?.project_id,
                }),
            ),
        )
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
    play: async (context) => {
        await settled(context)
        const task = await screen.findByPlaceholderText("Describe a task for Claude Code…", undefined, WAIT)
        await context.userEvent.type(task, "Fix the Safari login{Enter}")
        await expect(await screen.findByText(TOO_LONG)).toBeVisible()
        await expect(task).toHaveValue("Fix the Safari login")
        await expect(history.current?.location.pathname).toBe(NEW_SESSION_PATH)
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: MOBILE })
