import { delay, HttpResponse, http } from "msw"
import { useState } from "react"
import { fn } from "storybook/test"
import { sampleUser } from "@/test/sample-data"
import { ScreenAt, screen } from "@/test/screen-story"
import { mockAgentChoices, mockSessions } from "@/test/session-handlers"
import { sampleSessionSummaries } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { LoopPage, type LoopPageProps, type LoopSearch } from "./LoopPage"
import { mockLoops, sampleLoops } from "./loops-sample"

const LOOP_URL = "/api/workspaces/:slug/loops/:loop_id"
const SESSIONS_URL = "/api/workspaces/:slug/sessions"
// Weekday runs of "Triage new bugs" at 09:00 Europe/Warsaw.
const triageRunStarts = ["2026-12-18T08:00:00Z", "2026-12-17T08:00:00Z", "2026-12-16T08:00:00Z", "2026-12-15T08:00:00Z"]
const triageRuns = sampleSessionSummaries.slice(0, triageRunStarts.length).map((session, run) => ({
    ...session,
    title: "Triage new bugs",
    started_at: triageRunStarts[run] ?? session.started_at,
}))

const mockWorkspace = (role = "owner") =>
    http.get("/api/workspaces/:slug", ({ params }) =>
        HttpResponse.json({
            workspace_id: "01900000-0000-7000-8000-000000000001",
            name: "Acme Studio",
            slug: params.slug,
            role,
            session_close_days: 3,
            timezone: "Europe/Warsaw",
        }),
    )

function Stateful({ search: initial, onSearchChange, ...props }: LoopPageProps) {
    const [search, setSearch] = useState<LoopSearch>(initial)
    return (
        <LoopPage
            {...props}
            search={search}
            onSearchChange={(next) => {
                setSearch(next)
                onSearchChange(next)
            }}
        />
    )
}

const meta = preview.meta({
    title: "Pages/Loops/Loop",
    component: LoopPage,
    args: {
        workspace: "acme",
        loopId: "loop-triage",
        viewer: { user_id: sampleUser.user_id, role: "owner" },
        search: {},
        onSearchChange: fn(),
    },
    parameters: screen,
    render: (args) => (
        <ScreenAt path={`/acme/loops/${args.loopId}`}>
            <Stateful {...args} />
        </ScreenAt>
    ),
    beforeEach({ msw }) {
        msw.use(...mockLoops(sampleLoops), ...mockAgentChoices(), ...mockSessions(triageRuns), mockWorkspace())
    },
})

export const Overview = meta.story({})

export const MemberReadOnly = meta.story({
    args: { loopId: "loop-flaky-tests", viewer: { user_id: sampleUser.user_id, role: "member" } },
})

export const RunHistory = meta.story({ args: { search: { tab: "runs" } } })

export const RunHistoryLoading = meta.story({
    args: { search: { tab: "runs" } },
    beforeEach({ msw }) {
        msw.use(http.get(SESSIONS_URL, async () => delay("infinite")))
    },
})

export const RunHistoryError = meta.story({
    args: { search: { tab: "runs" } },
    beforeEach({ msw }) {
        msw.use(http.get(SESSIONS_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})

export const NoRunsYet = meta.story({
    args: { search: { tab: "runs" }, loopId: "loop-draft" },
    beforeEach({ msw }) {
        msw.use(...mockSessions([]))
    },
})

export const NotFound = meta.story({ args: { loopId: "loop-missing" } })

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(LOOP_URL, async () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(LOOP_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})
