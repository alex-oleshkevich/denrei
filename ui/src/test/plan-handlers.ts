import { HttpResponse, http } from "msw"
import type { EpicData } from "@/features/issues"
import { changeItem, removeItem } from "@/features/plans/plan-order"
import {
    type CreateFromPlanInput,
    type CriterionEdit,
    type KnownItem,
    type NewPlanItem,
    type PlanEpic,
    type PlanIssue,
    type PlanItemChange,
    type PlanSummary,
    type PlanView,
    withItem,
} from "@/features/plans/plans-data"
import { samplePlanReply, samplePlanSession } from "@/features/plans/plans-sample"
import type { NewSessionInput } from "@/features/sessions"
import { mockPlanBoard } from "./plan-board-handlers"
import { mockPlanDesign } from "./plan-design-handlers"
import { mockPlanFacts } from "./plan-facts-handlers"
import { mockPlanReplies } from "./plan-reply-handlers"
import { mockPlanRound } from "./plan-round-handlers"
import { sampleEpics, sampleProjects, sampleUser } from "./sample-data"
import { mockAgentChoices, mockSession } from "./session-handlers"

const PLANS_PATH = "/api/workspaces/:slug/plans"
const PLAN_PATH = `${PLANS_PATH}/:plan_id`
const ITEM_PATH = `${PLAN_PATH}/items/:plan_item_id`
const CREATED = 201
const NO_CONTENT = 204
const NOT_FOUND = 404
const UNPROCESSABLE = 422
const STALE_CRITERION = "Someone changed or removed this criterion. Nothing was overwritten."
const SERVER_ERROR = 500
const FIRST_ISSUE_NUMBER = 142
const TITLE_LENGTH = 60

type Item = { plan_item_id: string }

const payments = sampleProjects[2]?.project_id ?? ""

export const planEpics: EpicData[] = [
    ...sampleEpics,
    ...sampleEpics
        .slice(1, 2)
        .map((epic) => ({ ...epic, epic_id: "e-refunds", project_id: payments, title: "Refunds" })),
]

/** Puts back the items that `before` had and `now` lost, each at its old index. */
function withRestored<Row extends Item>(before: readonly Row[], now: readonly Row[], isBack: (row: Row) => boolean) {
    const rows = [...now]
    before.forEach((row, index) => {
        if (isBack(row) && !now.some(({ plan_item_id }) => plan_item_id === row.plan_item_id))
            rows.splice(index, 0, row)
    })
    return rows
}

function restoreItem(before: PlanView, now: PlanView, id: string): PlanView {
    const waited = new Set(
        before.issues.filter(({ blocked_by }) => blocked_by.includes(id)).map(({ plan_item_id }) => plan_item_id),
    )
    return {
        ...now,
        epics: withRestored<PlanEpic>(before.epics, now.epics, (epic) => epic.plan_item_id === id),
        issues: withRestored<PlanIssue>(
            before.issues,
            now.issues.map((issue) =>
                waited.has(issue.plan_item_id) ? { ...issue, blocked_by: [...issue.blocked_by, id] } : issue,
            ),
            (issue) => issue.plan_item_id === id || issue.epic_item_id === id,
        ),
    }
}

function edited(criteria: readonly string[] = [], { was, text }: CriterionEdit) {
    if (was === undefined) return text === undefined ? [...criteria] : [...criteria, text]
    const at = criteria.indexOf(was)
    return criteria.flatMap((other, index) => (index !== at ? [other] : text === undefined ? [] : [text]))
}

function isAsKnown({ epics, issues }: PlanView, id: string, { title, description, criteria }: KnownItem) {
    const epic = epics.find(({ plan_item_id }) => plan_item_id === id)
    const issue = issues.find(({ plan_item_id }) => plan_item_id === id)
    const item = epic ? { ...epic, criteria: [], issue: epic.epic } : issue
    const look = [title, description, criteria, null]
    return (
        item !== undefined &&
        !issues.some(({ epic_item_id }) => epic_item_id === id) &&
        JSON.stringify([item.title, item.description, item.criteria, item.issue]) === JSON.stringify(look)
    )
}

export type MockPlansOptions = {
    /** Every change of a plan answers with a server error. */
    failsToSave?: boolean
    /** The message Create answers with instead of creating. */
    createError?: string
    record?: (name: string) => void
}

/** Plans that live in memory, so what a person changes stays while the story is open. */
export function mockPlans(initial: readonly PlanView[], { failsToSave, createError, record }: MockPlansOptions = {}) {
    let plans = structuredClone(initial) as PlanView[]
    const trashedPlans = new Map<string, PlanView>()
    const beforeRemoval = new Map<string, PlanView>()
    const beforeCreate = new Map<number, PlanView>()
    const beforePick = new Map<string, PlanEpic>()
    let issueNumber = FIRST_ISSUE_NUMBER

    const find = (plan_id: unknown) => plans.find((plan) => plan.plan_id === plan_id)
    const missing = () => HttpResponse.json({ message: "Not found" }, { status: NOT_FOUND })

    const change = (plan_id: unknown, next: (plan: PlanView) => PlanView, extra: object = {}) => {
        if (failsToSave) return HttpResponse.json({ message: "Could not save. Try again." }, { status: SERVER_ERROR })
        const plan = find(plan_id)
        if (!plan) return missing()
        const changed = { ...next(plan), updated_at: new Date().toISOString() }
        plans = [changed, ...plans.filter((other) => other !== plan)]
        return HttpResponse.json({ ...changed, ...extra })
    }

    /** The row shows the text of the epic it is linked to, and its own again without one. */
    const pickEpic = (plan: PlanView, plan_item_id: string, epic_id: string | null): PlanView => {
        const picked = planEpics.find((epic) => epic.epic_id === epic_id)
        const project = sampleProjects.find(({ project_id }) => project_id === picked?.project_id)
        const epics = plan.epics.map((row): PlanEpic => {
            if (row.plan_item_id !== plan_item_id) return row
            if (!picked || !project) return beforePick.get(plan_item_id) ?? { ...row, epic: null }
            if (!row.epic) beforePick.set(plan_item_id, row)
            const epic = { epic_id: picked.epic_id, project_key: project.key, hue: picked.hue }
            return { ...row, title: picked.title, description: picked.description, epic }
        })
        return { ...plan, project: project ?? plan.project, epics }
    }

    const createFrom = (plan: PlanView, project_id: string): PlanView => {
        const project = sampleProjects.find((candidate) => candidate.project_id === project_id) ?? null
        const issues = plan.issues.map((issue) =>
            issue.issue || issue.is_later
                ? issue
                : {
                      ...issue,
                      issue: {
                          issue_id: `created-${issue.plan_item_id}`,
                          key: `${project?.key}-${issueNumber++}`,
                          status: { name: "Todo", category: "unstarted" as const },
                      },
                  },
        )
        const epics = plan.epics.map((epic) =>
            epic.epic || !issues.some((issue) => issue.issue && issue.epic_item_id === epic.plan_item_id)
                ? epic
                : {
                      ...epic,
                      epic: {
                          epic_id: `created-${epic.plan_item_id}`,
                          project_key: project?.key ?? "",
                          hue: "teal" as const,
                      },
                  },
        )
        return { ...plan, project, is_created: true, epics, issues }
    }

    return [
        http.get(PLANS_PATH, () =>
            HttpResponse.json(
                plans.map(({ session_id: _, epics: __, issues: ___, ...summary }): PlanSummary => summary),
            ),
        ),
        http.post(PLANS_PATH, async ({ request }) => {
            const input = (await request.json()) as Partial<NewSessionInput> & { prompt?: string }
            const plan: PlanView = {
                plan_id: crypto.randomUUID(),
                title: input.prompt?.slice(0, TITLE_LENGTH) ?? "New plan",
                project: sampleProjects.find(({ project_id }) => project_id === input.project_id) ?? null,
                owner: { user_id: sampleUser.user_id, name: sampleUser.name },
                is_created: false,
                updated_at: new Date().toISOString(),
                session_id: input.prompt ? samplePlanSession.session_id : null,
                epics: [],
                issues: [],
            }
            plans = [plan, ...plans]
            return HttpResponse.json(plan, { status: CREATED })
        }),
        http.get(PLAN_PATH, ({ params }) => {
            const plan = find(params.plan_id)
            return plan ? HttpResponse.json(plan) : missing()
        }),
        http.patch(PLAN_PATH, async ({ params, request }) => {
            const input = (await request.json()) as { title: string }
            return change(params.plan_id, (plan) => ({ ...plan, ...input }))
        }),
        http.delete(PLAN_PATH, ({ params }) => {
            const plan = find(params.plan_id)
            if (!plan) return missing()
            trashedPlans.set(plan.plan_id, plan)
            plans = plans.filter((other) => other !== plan)
            return new HttpResponse(null, { status: NO_CONTENT })
        }),
        http.post(`${PLAN_PATH}/restore`, ({ params }) => {
            const plan = trashedPlans.get(String(params.plan_id))
            if (!plan) return missing()
            plans = [plan, ...plans]
            return HttpResponse.json(plan)
        }),
        http.post(`${PLAN_PATH}/session`, ({ params }) =>
            change(params.plan_id, (plan) => ({ ...plan, session_id: samplePlanSession.session_id })),
        ),
        http.post(`${PLAN_PATH}/items`, async ({ params, request }) => {
            const item = (await request.json()) as NewPlanItem
            return change(params.plan_id, (plan) => withItem(plan, item))
        }),
        http.patch(ITEM_PATH, async ({ params, request }) => {
            const { epic_id, criterion, ...input } = (await request.json()) as PlanItemChange
            const id = String(params.plan_item_id)
            const criteria = find(params.plan_id)?.issues.find(({ plan_item_id }) => plan_item_id === id)?.criteria
            if (criterion?.was !== undefined && !criteria?.includes(criterion.was))
                return HttpResponse.json({ message: STALE_CRITERION }, { status: UNPROCESSABLE })
            return change(params.plan_id, (plan) => {
                const changed = changeItem(
                    plan,
                    id,
                    criterion ? { ...input, criteria: edited(criteria, criterion) } : input,
                )
                return epic_id === undefined ? changed : pickEpic(changed, id, epic_id)
            })
        }),
        http.get("/api/workspaces/:slug/projects/:project_id/epics", ({ params }) =>
            HttpResponse.json(planEpics.filter(({ project_id }) => project_id === params.project_id)),
        ),
        http.delete(ITEM_PATH, async ({ params, request }) => {
            const { known } = (await request.json()) as { known?: KnownItem }
            const id = String(params.plan_item_id)
            return change(params.plan_id, (plan) => {
                if (known && !isAsKnown(plan, id, known)) return plan
                beforeRemoval.set(id, plan)
                return removeItem(plan, id)
            })
        }),
        http.post(`${ITEM_PATH}/restore`, ({ params }) => {
            const id = String(params.plan_item_id)
            const before = beforeRemoval.get(id)
            return before ? change(params.plan_id, (plan) => restoreItem(before, plan, id)) : missing()
        }),
        http.post(`${PLAN_PATH}/create`, async ({ params, request }) => {
            const { project_id } = (await request.json()) as CreateFromPlanInput
            record?.("create")
            if (createError) return HttpResponse.json({ message: createError }, { status: UNPROCESSABLE })
            const hasDraft = find(params.plan_id)?.issues.some(({ issue, is_later }) => !issue && !is_later)
            const batch = hasDraft ? Date.now() : null
            return change(
                params.plan_id,
                (plan) => {
                    if (batch !== null) beforeCreate.set(batch, plan)
                    return createFrom(plan, project_id)
                },
                { batch },
            )
        }),
        http.post(`${PLAN_PATH}/create/undo`, async ({ params, request }) => {
            const { batch } = (await request.json()) as { batch?: number }
            if (batch === undefined)
                return HttpResponse.json({ message: "The batch field is required." }, { status: UNPROCESSABLE })
            const before = beforeCreate.get(batch)
            beforeCreate.delete(batch)
            return change(params.plan_id, (plan) => before ?? plan, { kept: [] })
        }),
        ...mockPlanFacts(),
        ...mockPlanBoard(),
        ...mockPlanDesign(),
        ...mockPlanReplies([samplePlanReply]),
        ...mockPlanRound(),
        ...mockSession(samplePlanSession),
        ...mockAgentChoices(),
    ]
}
