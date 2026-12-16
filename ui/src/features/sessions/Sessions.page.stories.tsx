import type { RouterHistory } from "@tanstack/react-router"
import { delay, HttpResponse, http } from "msw"
import { useState } from "react"
import { fn } from "storybook/test"
import { Route as ProjectRoute } from "@/routes/$workspace/projects.$key.sessions.index"
import { Route } from "@/routes/$workspace/sessions.index"
import { sampleProjects, sampleUser } from "@/test/sample-data"
import { AppAt, ScreenAt, screen as screenParameters } from "@/test/screen-story"
import { mockAgentChoices, mockSessions } from "@/test/session-handlers"
import { sampleSessionSummaries } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionsPage, type SessionsPageProps } from "./SessionsPage"
import type { SessionsSearch } from "./sessions-search"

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

export const Default = meta.story({})

export const AskingTab = meta.story({})

export const ByProject = meta.story({})

export const ByAgent = meta.story({})

export const ByStartedBy = meta.story({})

export const Searching = meta.story({})

export const NoMatch = meta.story({})

export const ClosedTabWithoutClosedSessions = meta.story({
    args: { search: { status: "closed" } },
    beforeEach({ msw }) {
        msw.use(...mockSessions(sampleSessionSummaries.filter((session) => session.status !== "closed")))
    },
})

export const OnlyClosedSessions = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockSessions(sampleSessionSummaries.filter((session) => session.status === "closed")))
    },
})

export const Empty = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockSessions([]))
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SESSIONS_URL, async () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SESSIONS_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})

const routeHistory: { current?: RouterHistory } = {}
const routed = (search?: Record<string, string>) => () => (
    <AppAt to={Route.to} params={{ workspace: "acme" }} search={search} historyRef={routeHistory} user={sampleUser} />
)

export const InTheApp = meta.story({
    render: routed(),
})

export const NewSessionFromTheCommandMenu = meta.story({
    render: routed(),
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
})

export const TabsAndFiltersSetTheUrl = meta.story({
    render: routed(),
})

export const ClearFiltersEmptiesTheUrl = meta.story({
    render: routed({ status: "closed", project: "MOB" }),
})

export const PerfSearch = meta.story({
    tags: ["perf", "!dev"],
})

export const PerfTab = meta.story({
    tags: ["perf", "!dev"],
})

export const PerfFilters = meta.story({
    tags: ["perf", "!dev"],
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: MOBILE })
