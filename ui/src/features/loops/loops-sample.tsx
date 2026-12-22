import { QueryClientProvider } from "@tanstack/react-query"
import { HttpResponse, http } from "msw"
import { type ComponentType, useState } from "react"
import { fn } from "storybook/test"
import { queryClient } from "@/lib/query-client"
import { sampleMembers, sampleProjects, sampleUser } from "@/test/sample-data"
import { sampleAgentChoices } from "@/test/session-samples"
import type { LoopPropertiesProps } from "./LoopProperties"
import type { LoopSummary, LoopView } from "./loops-data"
import { type LoopCommands, runBlockerOf } from "./use-loop-commands"

const LOOPS_PATH = "/api/workspaces/:slug/loops"
const NOT_FOUND = 404
const HOUR_MS = 3_600_000

const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR_MS).toISOString()

const [claude, codex] = sampleAgentChoices
const [, grace] = sampleMembers
const me = { user_id: sampleUser.user_id, name: "Sample User" }

export function sampleLoop(overrides: Partial<LoopView> = {}): LoopView {
    return {
        loop_id: "loop-triage",
        title: "Triage new bugs",
        description: "Label and route every bug filed since the last run.",
        instructions: "Read the bugs filed since the last run.\n\n- Add a priority\n- Assign the owner of the area",
        recurrence: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0",
        starts_on: "2026-12-01",
        enabled: true,
        next_run_at: "2027-01-04T08:00:00Z",
        upcoming_runs: ["2027-01-04T08:00:00Z", "2027-01-05T08:00:00Z", "2027-01-06T08:00:00Z"],
        agent: claude ? { user_id: claude.user_id, name: claude.name } : null,
        project: null,
        owner: me,
        last_run: { session_id: "session-1", status: "idle", started_at: hoursAgo(21), is_runner_offline: false },
        is_in_flight: false,
        has_instructions: true,
        ...overrides,
    }
}

export const sampleLoops: LoopView[] = [
    sampleLoop(),
    sampleLoop({
        loop_id: "loop-release-notes",
        title: "Draft release notes",
        description: null,
        recurrence: "FREQ=WEEKLY;BYDAY=FR;BYHOUR=16;BYMINUTE=30",
        project: sampleProjects[1] ?? null,
        next_run_at: "2027-01-08T15:30:00Z",
        upcoming_runs: ["2027-01-08T15:30:00Z", "2027-01-15T15:30:00Z", "2027-01-22T15:30:00Z"],
        last_run: { session_id: "session-2", status: "error", started_at: hoursAgo(120), is_runner_offline: false },
    }),
    sampleLoop({
        loop_id: "loop-flaky-tests",
        title: "Rerun flaky tests",
        description: "Retry the failing CI jobs and file an issue for each repeat failure.",
        recurrence: "FREQ=HOURLY;INTERVAL=2;BYMINUTE=15",
        project: sampleProjects[0] ?? null,
        agent: codex ? { user_id: codex.user_id, name: codex.name } : null,
        owner: grace ? { user_id: grace.user_id, name: grace.name } : me,
        next_run_at: "2027-01-04T10:15:00Z",
        upcoming_runs: ["2027-01-04T10:15:00Z", "2027-01-04T12:15:00Z", "2027-01-04T14:15:00Z"],
        last_run: { session_id: "session-3", status: "running", started_at: hoursAgo(0.1), is_runner_offline: false },
        is_in_flight: true,
    }),
    sampleLoop({
        loop_id: "loop-draft",
        title: "Untitled loop",
        description: null,
        instructions: "",
        has_instructions: false,
        recurrence: "FREQ=DAILY;BYHOUR=9;BYMINUTE=0",
        enabled: false,
        next_run_at: null,
        upcoming_runs: ["2027-01-04T08:00:00Z", "2027-01-05T08:00:00Z", "2027-01-06T08:00:00Z"],
        agent: null,
        last_run: null,
    }),
    sampleLoop({
        loop_id: "loop-billing",
        title: "Reconcile failed payments with the billing provider and post a summary to the finance channel",
        recurrence: "FREQ=MONTHLY;BYDAY=FR;BYSETPOS=-1;BYHOUR=17;BYMINUTE=0;COUNT=12",
        project: sampleProjects[2] ?? null,
        owner: grace ? { user_id: grace.user_id, name: grace.name } : me,
        enabled: false,
        next_run_at: null,
        upcoming_runs: ["2027-01-29T16:00:00Z", "2027-02-26T16:00:00Z", "2027-03-26T16:00:00Z"],
    }),
]

const noop = () => undefined

export const sampleLoopCommands = (loop: LoopSummary, canEdit = true): LoopCommands => ({
    loop_id: loop.loop_id,
    title: loop.title,
    isEnabled: loop.enabled,
    canEdit,
    canChangeOwner: canEdit,
    runBlocker: runBlockerOf(loop),
    run: noop,
    setEnabled: noop,
    duplicate: noop,
    remove: noop,
})

export const readOnlyLoopCommands = (loop: LoopSummary) => sampleLoopCommands(loop, false)

export const mockLoopPreview = () =>
    http.post(`${LOOPS_PATH}/preview`, () => HttpResponse.json({ upcoming_runs: sampleLoop().upcoming_runs }))

export const mockLoops = (loops: readonly LoopView[]) => [
    http.get(LOOPS_PATH, () => HttpResponse.json(loops.map(({ instructions, ...summary }): LoopSummary => summary))),
    http.get(`${LOOPS_PATH}/:loop_id`, ({ params }) => {
        const loop = loops.find(({ loop_id }) => loop_id === params.loop_id)
        return loop ? HttpResponse.json(loop) : new HttpResponse(null, { status: NOT_FOUND })
    }),
    mockLoopPreview(),
]

const people = sampleMembers.map(({ user_id, name }) => ({ id: user_id, name, hue: "blue" as const }))

export const loopBlockArgs = {
    loop: sampleLoop(),
    workspace: "acme",
    timeZone: "Europe/Warsaw",
    canEdit: true,
    canChangeOwner: true,
    agents: sampleAgentChoices,
    agentsState: "ready",
    onRetryAgents: fn(),
    projects: sampleProjects,
    people,
    errors: {},
    onChange: fn(async () => true),
    onEnabledChange: fn(),
} satisfies LoopPropertiesProps

type SearchProps<Search> = { search: Search; onSearchChange: (search: Search) => void }

export function useSearchState<Search>({ search: initial, onSearchChange }: SearchProps<Search>) {
    const [search, setSearch] = useState(initial)
    return {
        search,
        onSearchChange: (next: Search) => {
            setSearch(next)
            onSearchChange(next)
        },
    }
}

export const withLoopQueries = (className: string) => (Story: ComponentType) => (
    <QueryClientProvider client={queryClient}>
        <div className={className}>
            <Story />
        </div>
    </QueryClientProvider>
)
