import {
    closeWithEscape,
    INTERACTION_BUDGET_MS,
    OVERLAY_BUDGET_MS,
    p95ToFrameReady,
    press,
    typeInto,
} from "@denrei/kit/test/perf"
import type { RouterHistory } from "@tanstack/react-router"
import { delay, HttpResponse, http } from "msw"
import { useState } from "react"
import { expect, fn, screen, type userEvent as UserEvent, waitFor, within } from "storybook/test"
import { Route as ProjectRoute } from "@/routes/$workspace/projects.$key.sessions.index"
import { Route } from "@/routes/$workspace/sessions.index"
import { sampleProjects, sampleUser } from "@/test/sample-data"
import { AppAt, ScreenAt, screen as screenParameters, settled } from "@/test/screen-story"
import { mockAgentChoices, mockSessions } from "@/test/session-handlers"
import { sampleSessionSummaries } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionsPage, type SessionsPageProps } from "./SessionsPage"
import type { SessionsSearch } from "./sessions-search"

const WAIT = { timeout: 5000 }
const SESSIONS_URL = "/api/workspaces/:slug/sessions"
const MOBILE = { viewport: { value: "mobile1", isRotated: false } }

function Stateful({ search: initial, onSearchChange, workspace }: SessionsPageProps) {
    const [search, setSearch] = useState<SessionsSearch>(initial)
    return (
        <SessionsPage
            workspace={workspace}
            search={search}
            onSearchChange={(next) => {
                setSearch(next)
                onSearchChange(next)
            }}
        />
    )
}

const meta = preview.meta({
    title: "Pages/Sessions/Sessions",
    component: SessionsPage,
    args: { workspace: "acme", search: {}, onSearchChange: fn() },
    parameters: screenParameters,
    render: (args) => (
        <ScreenAt path="/acme/sessions">
            <Stateful {...args} />
        </ScreenAt>
    ),
    beforeEach({ msw }) {
        msw.use(...mockSessions(sampleSessionSummaries), ...mockAgentChoices())
    },
})

const listedTitles = () =>
    screen
        .getAllByRole("link")
        .filter((link) => link.closest("[data-list-row]"))
        .map((link) => link.textContent)

const chooseFilter = async ({ click }: Pick<typeof UserEvent, "click">, filter: string, option: string) => {
    await click(await screen.findByRole("button", { name: "Filters" }))
    await click(await screen.findByRole("button", { name: new RegExp(`^${filter}:`) }))
    await click(await screen.findByRole("option", { name: option }))
}

const sessionAt = (index: number) => sampleSessionSummaries[index] as (typeof sampleSessionSummaries)[number]

export const Default = meta.story({
    play: async (context) => {
        await settled(context)
        await expect(
            await screen.findByRole("link", { name: "Login button does nothing on Safari" }, WAIT),
        ).toBeVisible()
        await expect(screen.getByText("Sessions")).toBeVisible()
        await expect(screen.getByRole("button", { name: "New session" })).toHaveAttribute("href", "/acme/sessions/new")
        await expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Open", "Asking", "Closed"])
        await expect(screen.getByRole("tablist", { name: "Session views" })).toBeVisible()
        await expect(screen.getByRole("tab", { name: "Open", selected: true })).toBeVisible()
        await expect(listedTitles()).toHaveLength(6)
        await expect(screen.queryByText("Webhook retries should back off exponentially")).toBeNull()
        const row = within(
            screen
                .getByRole("link", { name: "Login button does nothing on Safari" })
                .closest("[data-list-row]") as HTMLElement,
        )
        await expect(row.getByRole("img", { name: "Running" })).toBeVisible()
        await expect(row.getByText("Claude Code")).toBeVisible()
        await expect(row.getByText("opus-4.5 · high")).toBeVisible()
        await expect(row.getByText("31%")).toBeVisible()
        await expect(row.getByText("$1.84")).toBeVisible()
        await expect(screen.queryByText(/61%|5-hour/)).toBeNull()
    },
})

export const AskingTab = meta.story({
    play: async (context) => {
        await settled(context)
        await screen.findByRole("tab", { name: "Open" }, WAIT)
        await context.userEvent.click(screen.getByRole("tab", { name: "Asking" }))
        await expect(context.args.onSearchChange).toHaveBeenCalledWith({ status: "asking" })
        await waitFor(() => expect(listedTitles()).toEqual(["Fix the token refresh race in the API client"]))
        await context.userEvent.click(screen.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: /^Status:/ })).toHaveTextContent("Asking")
    },
})

export const ByProject = meta.story({
    play: async (context) => {
        await settled(context)
        await screen.findByRole("link", { name: "Login button does nothing on Safari" }, WAIT)
        await chooseFilter(context.userEvent, "Project", "Mobile app")
        await expect(context.args.onSearchChange).toHaveBeenCalledWith({ project: "MOB" })
        await waitFor(() =>
            expect(listedTitles()).toEqual(["Login button does nothing on Safari", "Plan the offline sync epic"]),
        )
    },
})

export const ByAgent = meta.story({
    play: async (context) => {
        await settled(context)
        await screen.findByRole("link", { name: "Login button does nothing on Safari" }, WAIT)
        await chooseFilter(context.userEvent, "Agent", "Codex")
        await expect(context.args.onSearchChange).toHaveBeenCalledWith({ agent: sessionAt(2).agent?.user_id })
        await waitFor(() =>
            expect(listedTitles()).toEqual([
                "Summarize this week's payment failures and group them by cause.",
                "Split the invoice PDF renderer into layout and drawing, and keep the output identical.",
            ]),
        )
    },
})

export const ByStartedBy = meta.story({
    play: async (context) => {
        await settled(context)
        await screen.findByRole("link", { name: "Login button does nothing on Safari" }, WAIT)
        await chooseFilter(context.userEvent, "Started by", sessionAt(1).started_by?.name as string)
        await expect(context.args.onSearchChange).toHaveBeenCalledWith({ started_by: sessionAt(1).started_by?.user_id })
        await waitFor(() => expect(listedTitles()).toHaveLength(3))
    },
})

export const Searching = meta.story({
    play: async (context) => {
        await settled(context)
        await screen.findByRole("link", { name: "Login button does nothing on Safari" }, WAIT)
        await context.userEvent.type(screen.getByRole("textbox", { name: "Search sessions" }), "safari")
        await waitFor(() => expect(listedTitles()).toEqual(["Login button does nothing on Safari"]))
        await expect(context.args.onSearchChange).not.toHaveBeenCalled()
    },
})

export const NoMatch = meta.story({
    play: async (context) => {
        await settled(context)
        await screen.findByRole("tab", { name: "Open" }, WAIT)
        await context.userEvent.click(screen.getByRole("tab", { name: "Closed" }))
        await context.userEvent.type(screen.getByRole("textbox", { name: "Search sessions" }), "safari")
        await expect(await screen.findByText("No sessions match")).toBeVisible()
        await context.userEvent.click(screen.getByRole("button", { name: "Clear filters" }))
        await expect(context.args.onSearchChange).toHaveBeenLastCalledWith({})
        await expect(screen.getByRole("textbox", { name: "Search sessions" })).toHaveValue("")
        await waitFor(() => expect(listedTitles()).toHaveLength(6))
    },
})

export const ClosedTabWithoutClosedSessions = meta.story({
    args: { search: { status: "closed" } },
    beforeEach({ msw }) {
        msw.use(...mockSessions(sampleSessionSummaries.filter((session) => session.status !== "closed")))
    },
    play: async (context) => {
        await settled(context)
        await expect(await screen.findByText("No closed sessions", undefined, WAIT)).toBeVisible()
        await expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull()
        await expect(screen.queryByText(/No sessions match/)).toBeNull()
    },
})

export const OnlyClosedSessions = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockSessions(sampleSessionSummaries.filter((session) => session.status === "closed")))
    },
    play: async (context) => {
        await settled(context)
        await expect(await screen.findByText("No open sessions", undefined, WAIT)).toBeVisible()
        await expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull()
        await expect(screen.getAllByRole("button", { name: "New session" })).toHaveLength(2)
    },
})

export const Empty = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockSessions([]))
    },
    play: async (context) => {
        await settled(context)
        await expect(await screen.findByRole("heading", { name: "Start a session" }, WAIT)).toBeVisible()
        await expect(
            await screen.findByPlaceholderText("Describe a task for Claude Code…", undefined, WAIT),
        ).toBeVisible()
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SESSIONS_URL, async () => delay("infinite")))
    },
    play: async (context) => {
        await settled(context)
        await expect(await screen.findByRole("status", { name: "Loading sessions" }, WAIT)).toBeVisible()
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SESSIONS_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
    play: async (context) => {
        await settled(context)
        await expect(await screen.findByText("Could not load sessions. Try again.", undefined, WAIT)).toBeVisible()
        await expect(screen.getByRole("button", { name: "Reload" })).toBeVisible()
    },
})

const routeHistory: { current?: RouterHistory } = {}
const routed = (search?: Record<string, string>) => () => (
    <AppAt to={Route.to} params={{ workspace: "acme" }} search={search} historyRef={routeHistory} user={sampleUser} />
)

export const InTheApp = meta.story({
    render: routed(),
    play: async (context) => {
        await settled(context)
        await screen.findByRole("link", { name: "Login button does nothing on Safari" }, WAIT)
        const workspaceNav = within(screen.getByRole("navigation", { name: "Workspace" }))
        await expect(
            workspaceNav
                .getAllByRole("link")
                .slice(0, 3)
                .map((link) => link.textContent),
        ).toEqual(["Inbox", "Sessions", "Wiki"])
        await expect(workspaceNav.getByRole("link", { name: "Sessions" })).toHaveAttribute("href", "/acme/sessions")
        await expect(screen.getByRole("link", { name: "Login button does nothing on Safari" })).toHaveAttribute(
            "href",
            "/acme/sessions/session-1",
        )
        await expect(screen.getByRole("button", { name: "New session" })).toHaveAttribute("href", "/acme/sessions/new")
    },
})

export const NewSessionFromTheCommandMenu = meta.story({
    render: routed(),
    play: async (context) => {
        await settled(context)
        await screen.findByRole("link", { name: "Login button does nothing on Safari" }, WAIT)
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.type(await screen.findByRole("combobox"), "new session")
        await context.userEvent.keyboard("{Enter}")
        await waitFor(() => expect(routeHistory.current?.location.pathname).toBe("/acme/sessions/new"))
    },
})

export const InAProject = meta.story({
    render: () => (
        <AppAt
            to={ProjectRoute.to}
            params={{ workspace: "acme", key: "MOB" }}
            historyRef={routeHistory}
            user={sampleUser}
        />
    ),
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/acme/projects", () => HttpResponse.json(sampleProjects)))
    },
    play: async (context) => {
        await settled(context)
        await screen.findByRole("link", { name: "Login button does nothing on Safari" }, WAIT)
        await waitFor(() =>
            expect(listedTitles()).toEqual(["Login button does nothing on Safari", "Plan the offline sync epic"]),
        )
        await expect(screen.getByRole("link", { name: "Mobile app" })).toBeVisible()
        await expect(screen.getByRole("button", { name: "New session" })).toHaveAttribute(
            "href",
            "/acme/sessions/new?project=MOB",
        )
        await context.userEvent.click(screen.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: /^Agent:/ })).toBeVisible()
        await expect(screen.queryByRole("button", { name: /^Project:/ })).toBeNull()
    },
})

export const ProjectNotFound = meta.story({
    render: () => (
        <AppAt
            to={ProjectRoute.to}
            params={{ workspace: "acme", key: "NOPE" }}
            historyRef={routeHistory}
            user={sampleUser}
        />
    ),
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/acme/projects", () => HttpResponse.json(sampleProjects)))
    },
    play: async (context) => {
        await settled(context)
        await expect(await screen.findByText(/not found/i, undefined, WAIT)).toBeVisible()
    },
})

export const TabsAndFiltersSetTheUrl = meta.story({
    render: routed(),
    play: async (context) => {
        await settled(context)
        await screen.findByRole("tab", { name: "Open" }, WAIT)
        await context.userEvent.click(screen.getByRole("tab", { name: "Asking" }))
        await waitFor(() => expect(routeHistory.current?.location.search).toBe("?status=asking"))
        await context.userEvent.click(screen.getByRole("tab", { name: "Open" }))
        await waitFor(() => expect(routeHistory.current?.location.search).toBe(""))
        await chooseFilter(context.userEvent, "Project", "Mobile app")
        await waitFor(() => expect(routeHistory.current?.location.search).toBe("?project=MOB"))
        await context.userEvent.keyboard("{Escape}")
        await chooseFilter(context.userEvent, "Agent", "Codex")
        await waitFor(() =>
            expect(routeHistory.current?.location.search).toContain(`agent=${sessionAt(2).agent?.user_id}`),
        )
        await context.userEvent.keyboard("{Escape}")
        await chooseFilter(context.userEvent, "Started by", sessionAt(1).started_by?.name as string)
        await waitFor(() => expect(routeHistory.current?.location.search).toContain("started_by="))
    },
})

export const ClearFiltersEmptiesTheUrl = meta.story({
    render: routed({ status: "closed", project: "MOB" }),
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await screen.findByRole("button", { name: "Clear filters" }, WAIT))
        await waitFor(() => expect(routeHistory.current?.location.search).toBe(""))
    },
})

export const PerfSearch = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const input = (await canvas.findByRole("textbox", { name: "Search sessions" }, WAIT)) as HTMLInputElement
        const p95 = await p95ToFrameReady({ run: () => typeInto(input, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

export const PerfTab = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const asking = await canvas.findByRole("tab", { name: "Asking" }, WAIT)
        const open = canvas.getByRole("tab", { name: "Open" })
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                press(open)
                await new Promise(requestAnimationFrame)
            },
            run: () => press(asking),
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

export const PerfFilters = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Filters" }, WAIT)
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape("[data-slot=popover-content]"),
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: MOBILE })
