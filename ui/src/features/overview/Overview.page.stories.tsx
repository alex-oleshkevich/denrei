import { delay, HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/index"
import { mockWriterDialog, overviewLoop, sampleOverview, unwrittenOverview } from "@/test/overview-samples"
import { sampleMembers, sampleUser, sampleWorkspaces } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import type { OverviewView } from "./overview-data"

const OVERVIEW_URL = "/api/workspaces/:slug/overview"

const [, grace] = sampleMembers
const member = {
    ...sampleUser,
    workspaces: sampleWorkspaces.map((workspace) => ({ ...workspace, role: "member" as const })),
}

const overviewOf = (overview: OverviewView) => ({ parameters: { overview } })

const meta = preview.meta({
    title: "Pages/Overview/Overview",
    parameters: screen,
    render: (_, { parameters }) => (
        <AppAt to={Route.to} params={{ workspace: "acme" }} user={parameters.user ?? sampleUser} />
    ),
    beforeEach({ msw, parameters }) {
        msw.use(...mockWriterDialog())
        if (parameters.overview) msw.use(http.get(OVERVIEW_URL, () => HttpResponse.json(parameters.overview)))
    },
})

export const Default = meta.story()

export const NoAgent = meta.story(overviewOf(unwrittenOverview))

export const NoAgentReadOnly = meta.story({
    parameters: {
        user: member,
        overview: {
            ...unwrittenOverview,
            loop: { ...overviewLoop, agent: null, owner: { user_id: grace?.user_id ?? "", name: grace?.name ?? "" } },
        },
    },
})

export const AgentGone = meta.story(overviewOf(sampleOverview({ loop: { ...overviewLoop, agent: null } })))

export const Writing = meta.story(
    overviewOf(
        sampleOverview({
            loop: {
                ...overviewLoop,
                is_in_flight: true,
                last_run: {
                    session_id: "session-9",
                    status: "running",
                    started_at: new Date().toISOString(),
                    is_runner_offline: false,
                },
            },
        }),
    ),
)

export const AgentOffline = meta.story(
    overviewOf(
        sampleOverview({
            loop: {
                ...overviewLoop,
                last_run: overviewLoop.last_run && { ...overviewLoop.last_run, is_runner_offline: true },
            },
        }),
    ),
)

export const Paused = meta.story(overviewOf(sampleOverview({ loop: { ...overviewLoop, enabled: false } })))

export const WritingFirstPage = meta.story(
    overviewOf({ ...unwrittenOverview, loop: { ...overviewLoop, is_in_flight: true } }),
)

export const LastRunFailed = meta.story(
    overviewOf(
        sampleOverview({
            loop: { ...overviewLoop, last_run: overviewLoop.last_run && { ...overviewLoop.last_run, status: "error" } },
        }),
    ),
)

export const NothingWaits = meta.story(overviewOf(sampleOverview({ waiting: [] })))

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(OVERVIEW_URL, () => delay("infinite")))
    },
})

export const Failed = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(OVERVIEW_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
