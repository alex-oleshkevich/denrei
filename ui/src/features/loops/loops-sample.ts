import { HttpResponse, http } from "msw"
import { sampleMembers, sampleProjects, sampleUser } from "@/test/sample-data"
import { sampleAgentChoices } from "@/test/session-samples"
import type { LoopSummary, LoopView } from "./loops-data"
import { type LoopCommands, runBlockerOf } from "./use-loop-commands"

const LOOPS_PATH = "/api/workspaces/:slug/loops"
const LOOP_PATH = `${LOOPS_PATH}/:loop_id`
const CREATED = 201
const NO_CONTENT = 204
const NOT_FOUND = 404
const CONFLICT = 409
const MINUTE_MS = 60_000
const HOUR_MS = 3_600_000
const DAY_MS = 86_400_000
const WEEK_DAYS = 7
const FRIDAY = 5
const RUNS_SHOWN = 3
const SAMPLE_TIME_ZONE = "Europe/Warsaw"

const inHours = (hours: number) => new Date(Date.now() + hours * HOUR_MS).toISOString()

const zoneHour = (at: number) =>
    Number(
        new Intl.DateTimeFormat("en-GB", { timeZone: SAMPLE_TIME_ZONE, hour: "numeric", hourCycle: "h23" }).format(at),
    )

// The next runs at hour:minute in the sample time zone, on the days isRunDay accepts (a UTC midnight).
function runsAt(hour: number, minute: number, isRunDay: (day: Date) => boolean = () => true): string[] {
    const runs: string[] = []
    for (let day = Math.floor(Date.now() / DAY_MS) * DAY_MS; runs.length < RUNS_SHOWN; day += DAY_MS) {
        const wallTime = day + hour * HOUR_MS + minute * MINUTE_MS
        const zoneOffset = (zoneHour(wallTime) - new Date(wallTime).getUTCHours() + 24) % 24
        const run = wallTime - zoneOffset * HOUR_MS
        if (run > Date.now() && isRunDay(new Date(day))) runs.push(new Date(run).toISOString())
    }
    return runs
}

function runsEveryOtherHourAt(minute: number): string[] {
    const runs: string[] = []
    for (let hour = Math.floor(Date.now() / HOUR_MS) * HOUR_MS; runs.length < RUNS_SHOWN; hour += HOUR_MS) {
        const run = hour + minute * MINUTE_MS
        if (run > Date.now() && zoneHour(hour) % 2 === 0) runs.push(new Date(run).toISOString())
    }
    return runs
}

const isWeekday = (day: Date) => day.getUTCDay() >= 1 && day.getUTCDay() <= FRIDAY
const isFriday = (day: Date) => day.getUTCDay() === FRIDAY
const isLastFriday = (day: Date) =>
    isFriday(day) && new Date(day.getTime() + WEEK_DAYS * DAY_MS).getUTCMonth() !== day.getUTCMonth()

const triageRuns = runsAt(9, 0, isWeekday)
const releaseNoteRuns = runsAt(16, 30, isFriday)
const flakyTestRuns = runsEveryOtherHourAt(15)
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
        next_run_at: triageRuns[0] ?? null,
        upcoming_runs: triageRuns,
        agent: claude ? { user_id: claude.user_id, name: claude.name } : null,
        project: null,
        owner: me,
        last_run: { session_id: "session-1", status: "idle", started_at: inHours(-21) },
        is_in_flight: false,
        has_instructions: true,
        updated_at: "2026-12-18T09:00:00Z",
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
        next_run_at: releaseNoteRuns[0] ?? null,
        upcoming_runs: releaseNoteRuns,
        last_run: { session_id: "session-2", status: "error", started_at: inHours(-120) },
    }),
    sampleLoop({
        loop_id: "loop-flaky-tests",
        title: "Rerun flaky tests",
        description: "Retry the failing CI jobs and file an issue for each repeat failure.",
        recurrence: "FREQ=HOURLY;INTERVAL=2;BYMINUTE=15",
        project: sampleProjects[0] ?? null,
        agent: codex ? { user_id: codex.user_id, name: codex.name } : null,
        owner: grace ? { user_id: grace.user_id, name: grace.name } : me,
        next_run_at: flakyTestRuns[0] ?? null,
        upcoming_runs: flakyTestRuns,
        last_run: { session_id: "session-3", status: "running", started_at: inHours(-0.1) },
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
        upcoming_runs: runsAt(9, 0),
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
        upcoming_runs: runsAt(17, 0, isLastFriday),
    }),
]

const noop = () => undefined

export const sampleLoopCommands = (loop: LoopSummary, canEdit = true): LoopCommands => ({
    loop_id: loop.loop_id,
    title: loop.title,
    isEnabled: loop.enabled,
    canEdit,
    canChangeOwner: canEdit,
    runBlocker: runBlockerOf(loop, false, sampleAgentChoices),
    run: noop,
    setEnabled: noop,
    duplicate: noop,
    remove: noop,
})

export const readOnlyLoopCommands = (loop: LoopSummary) => sampleLoopCommands(loop, false)

export type LoopsMockOptions = { failRun?: boolean }

export const mockLoops = (initial: readonly LoopView[], { failRun }: LoopsMockOptions = {}) => {
    let loops = structuredClone([...initial])

    return [
        http.get(LOOPS_PATH, () =>
            HttpResponse.json(loops.map(({ instructions, ...summary }): LoopSummary => summary)),
        ),
        http.post(LOOPS_PATH, async ({ request }) => {
            const input = (await request.json()) as Partial<LoopView>
            const draft = sampleLoop({ ...sampleLoops[3], ...input, loop_id: `loop-new-${loops.length}` })
            loops = [...loops, draft]
            return HttpResponse.json(draft, { status: CREATED })
        }),
        http.post(`${LOOPS_PATH}/preview`, () =>
            HttpResponse.json({ upcoming_runs: [inHours(5), inHours(29), inHours(53)] }),
        ),
        http.get(LOOP_PATH, ({ params }) => {
            const loop = loops.find(({ loop_id }) => loop_id === params.loop_id)
            return loop ? HttpResponse.json(loop) : new HttpResponse(null, { status: NOT_FOUND })
        }),
        http.patch(LOOP_PATH, async ({ params, request }) => {
            const change = (await request.json()) as Partial<LoopView>
            loops = loops.map((loop) => (loop.loop_id === params.loop_id ? { ...loop, ...change } : loop))
            return HttpResponse.json(loops.find(({ loop_id }) => loop_id === params.loop_id))
        }),
        http.delete(LOOP_PATH, ({ params }) => {
            loops = loops.filter(({ loop_id }) => loop_id !== params.loop_id)
            return new HttpResponse(null, { status: NO_CONTENT })
        }),
        http.post(`${LOOP_PATH}/runs`, () =>
            failRun
                ? HttpResponse.json({ message: "This loop is still running." }, { status: CONFLICT })
                : HttpResponse.json({ session_id: "session-new" }, { status: CREATED }),
        ),
        http.post(`${LOOP_PATH}/duplicate`, ({ params }) => {
            const source = loops.find(({ loop_id }) => loop_id === params.loop_id) ?? sampleLoop()
            const copy = {
                ...source,
                loop_id: `${source.loop_id}-copy`,
                title: `${source.title} (copy)`,
                enabled: false,
            }
            loops = [...loops, copy]
            return HttpResponse.json(copy, { status: CREATED })
        }),
    ]
}
