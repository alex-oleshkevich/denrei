import type { Hue } from "@denrei/kit/components/app/initial-mark"
import { toast } from "@denrei/kit/components/ui/toast"
import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import type { StatusIconData } from "@/features/issues"
import type { ProjectData } from "@/features/projects"
import type { MemberRef, NewSessionInput } from "@/features/sessions"
import { ApiError, type ApiMethod, api, apiErrorMessage, isRefusal } from "@/lib/api"
import type { CarryTo } from "@/lib/carried-text"
import { useLiveFetch } from "@/lib/live"
import { createSaveQueue } from "@/lib/live/save-queue"
import { workspaceQueryKey } from "@/lib/live/sync"
import { changeItem, removeItem } from "./plan-order"

const NOT_FOUND = 404
const MAX_RETRIES = 2
/** A change in any tab of a plan moves the plan up in the list. */
const LIST_MODELS = [
    "plans",
    "plan_items",
    "plan_facts",
    "plan_scratchpads",
    "references",
    "mockups",
    "projects",
    "workspace_members",
]

export type PlanSummary = {
    plan_id: string
    title: string
    project: ProjectData | null
    owner: MemberRef
    is_created: boolean
    updated_at: string
}

export type PlanEpic = {
    plan_item_id: string
    title: string
    description: string
    epic: { epic_id: string; project_key: string; hue: Hue } | null
}

export type PlanIssue = {
    plan_item_id: string
    epic_item_id: string
    title: string
    description: string
    criteria: string[]
    is_later: boolean
    blocked_by: string[]
    issue: { issue_id: string; key: string; status: StatusIconData } | null
}

export type PlanView = PlanSummary & { session_id: string | null; epics: PlanEpic[]; issues: PlanIssue[] }

/** `was` is the text the person saw: without it the criterion is new, and without `text` it goes. */
export type CriterionEdit = { was?: string; text?: string }

/** Only what the person adds and removes, so blockers that someone else set meanwhile stay. */
export type BlockersEdit = { add: readonly string[]; remove: readonly string[] }

/** `position` counts from zero in the list the item ends in. An issue that changes lists without one goes last. */
export type PlanItemChange = Partial<
    Pick<PlanIssue, "title" | "description" | "criteria" | "is_later" | "epic_item_id">
> & { position?: number; epic_id?: string | null; criterion?: CriterionEdit; blockers?: BlockersEdit }

/** What Undo or Redo knew of an item. One that says or holds something else by now stays. */
export type KnownItem = Pick<PlanIssue, "title" | "description" | "criteria">

export type NewPlanItem =
    | { kind: "epic"; plan_item_id: string; title: string }
    | { kind: "issue"; plan_item_id: string; title: string; epic_item_id: string }

/** Without a text the plan starts empty and has no session. */
export type NewPlanInput = Partial<NewSessionInput>

export type CreateFromPlanInput = { project_id: string; release_id: string | null; memory_fact_ids: string[] }

/** Names what one press of Create made, for Undo. Nothing when it made nothing. */
export type CreateBatch = number | null

/** What an agent changed and a person can undo. Without a prompt it came from outside the plan's chat. */
export type PlanReply = {
    change_id: string
    prompt_entry_id: string | null
    agent: MemberRef | null
    created_at: string
    /** The changed items that the board still shows. */
    board_item_ids: string[]
    has_facts: boolean
}

export type UndoneReply = { kept: string[]; has_kept_changes: boolean; has_kept_created: boolean }

// One request at a time per plan, so the server gets the changes in the order the person made them.
export const planRequests = createSaveQueue<unknown>({ waitsForConnection: true })
export const factRequests = createSaveQueue<unknown>({ waitsForConnection: true })
export const factsPath = (slug: string, planId: string) => `${planPath(slug, planId)}/facts`
export const queueKey = (slug: string, planId: string) => `${slug}:${planId}`

// The board saves through the same queue, and its replies say nothing about the plan.
const latestSaves = new Map<string, Promise<PlanView>>()

const plansPath = (slug: string) => `/api/workspaces/${encodeURIComponent(slug)}/plans`
export const planPath = (slug: string, planId: string) => `${plansPath(slug)}/${encodeURIComponent(planId)}`

const listKeyOf = (slug: string) => workspaceQueryKey(slug, "plans", "")
const planKeyOf = (slug: string, planId: string) => workspaceQueryKey(slug, "plans", planId)

const isMissing = (error: unknown) => error instanceof ApiError && error.status === NOT_FOUND

export function withItem(plan: PlanView, input: NewPlanItem): PlanView {
    const { kind, ...item } = input
    if (kind === "epic") return { ...plan, epics: [...plan.epics, { ...item, description: "", epic: null }] }
    const { epic_item_id } = input
    const issue = { ...item, epic_item_id, description: "", criteria: [], is_later: false, blocked_by: [], issue: null }
    return { ...plan, issues: [...plan.issues, issue] }
}

export function usePlans(slug: string, enabled = true) {
    const { getToken } = useAuthAdapter()
    const query = useLiveFetch(slug, LIST_MODELS, enabled ? "" : undefined, () =>
        api<PlanSummary[]>("GET", plansPath(slug), undefined, getToken),
    )

    return {
        plans: query.data ?? [],
        isLoading: query.isLoading,
        error: query.isError ? "Could not load plans. Try again." : undefined,
        retry: () => void query.refetch(),
    }
}

export function usePlan(slug: string, planId: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const queryKey = planKeyOf(slug, planId)
    const query = useLiveFetch(
        slug,
        ["plans", "issues", "issue_relations", "epics", "projects"],
        planId,
        async () => {
            // Between two saves the server still has the older plan.
            await planRequests.settled(queueKey(slug, planId))
            return api<PlanView>("GET", planPath(slug, planId), undefined, getToken)
        },
        {
            retry: (count, error) => !isMissing(error) && count < MAX_RETRIES,
            patch: (model, changes) => {
                const plan = queryClient.getQueryData<PlanView>(queryKey)
                const isInPlan = (id: string) => plan?.issues.some(({ issue }) => issue?.issue_id === id)
                const isLinked = (id: string) => plan?.epics.some(({ epic }) => epic?.epic_id === id)
                if (model === "plans" && !changes.some(({ id }) => id === planId)) return
                if ((model === "issues" || model === "issue_relations") && !changes.some(({ id }) => isInPlan(id)))
                    return
                if (model === "epics" && !changes.some(({ id }) => isLinked(id))) return
                void queryClient.invalidateQueries({ queryKey, exact: true })
            },
        },
    )

    return {
        plan: query.data,
        isLoading: query.isLoading,
        notFound: isMissing(query.error),
        error: query.isError ? "Could not load the plan. Try again." : undefined,
        retry: () => void query.refetch(),
    }
}

/** The newest first. */
export function usePlanReplies(slug: string, planId: string | undefined) {
    const { getToken } = useAuthAdapter()
    const query = useLiveFetch(slug, "plan_changes", planId, () =>
        api<PlanReply[]>("GET", `${planPath(slug, planId ?? "")}/replies`, undefined, getToken),
    )

    return query.data
}

export type PlanActions = ReturnType<typeof usePlanActions>

export function usePlanActions(slug: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()

    return useMemo(() => {
        const listKey = listKeyOf(slug)

        const showSummary = (planId: string, change: Partial<PlanSummary>) =>
            queryClient.setQueryData<PlanSummary[]>(listKey, (plans) =>
                plans?.map((plan) => (plan.plan_id === planId ? { ...plan, ...change } : plan)),
            )

        const showPlan = (plan: PlanView) => {
            const { session_id: _, epics: __, issues: ___, ...summary } = plan
            queryClient.setQueryData(planKeyOf(slug, plan.plan_id), plan)
            showSummary(plan.plan_id, summary)
        }

        const reload = (planId: string) => {
            void queryClient.invalidateQueries({ queryKey: listKey, exact: true })
            void queryClient.invalidateQueries({ queryKey: planKeyOf(slug, planId), exact: true })
        }

        const send = <Reply = PlanView>(method: ApiMethod, path: string, body: unknown = {}) =>
            api<Reply>(method, path, body, getToken)

        // Resolves false after a toast when the change did not go through.
        const save = async (
            planId: string,
            request: () => Promise<PlanView>,
            expected: (plan: PlanView) => PlanView = (plan) => plan,
        ) => {
            const queryKey = planKeyOf(slug, planId)
            const before = queryClient.getQueryData<PlanView>(queryKey)
            const saving = planRequests.saveInOrder(queueKey(slug, planId), request)
            latestSaves.set(queryKey.join(), saving)
            void queryClient.cancelQueries({ queryKey, exact: true })
            if (before) showPlan(expected(before))
            const shown = queryClient.getQueryData<PlanView>(queryKey)

            try {
                const plan = await saving
                if (latestSaves.get(queryKey.join()) === saving) showPlan(plan)
                return true
            } catch (failure) {
                if (before && queryClient.getQueryData(queryKey) === shown) showPlan(before)
                reload(planId)
                toast.add({ title: apiErrorMessage(failure), type: "error" })
                return false
            }
        }

        const itemPath = (planId: string, itemId: string) =>
            `${planPath(slug, planId)}/items/${encodeURIComponent(itemId)}`

        return {
            /** The plan with every change made so far, also before React draws it. */
            shown: (planId: string) => queryClient.getQueryData<PlanView>(planKeyOf(slug, planId)),
            create: async ({ text, ...session }: NewPlanInput) => {
                const plan = await send("POST", plansPath(slug), { ...session, prompt: text })
                queryClient.setQueryData(planKeyOf(slug, plan.plan_id), plan)
                void queryClient.invalidateQueries({ queryKey: listKey, exact: true })
                return plan
            },
            startSession: async (planId: string, input: NewSessionInput, carryTo: CarryTo) => {
                const { session_id } = await send("POST", `${planPath(slug, planId)}/session`, input)
                if (session_id) carryTo(session_id)
                // The rest of the reply can be older than an edit made while the session started.
                queryClient.setQueryData<PlanView>(planKeyOf(slug, planId), (plan) => plan && { ...plan, session_id })
            },
            rename: (planId: string, title: string) => {
                showSummary(planId, { title })
                return save(
                    planId,
                    () => send("PATCH", planPath(slug, planId), { title }),
                    (plan) => ({ ...plan, title }),
                )
            },
            setProject: (planId: string, project: ProjectData) => {
                showSummary(planId, { project })
                return save(
                    planId,
                    () => send("PATCH", planPath(slug, planId), { project_id: project.project_id }),
                    (plan) => ({ ...plan, project }),
                )
            },
            remove: async (planId: string) => {
                queryClient.setQueryData<PlanSummary[]>(listKey, (plans) =>
                    plans?.filter((plan) => plan.plan_id !== planId),
                )
                await planRequests
                    .saveInOrder(queueKey(slug, planId), () => send<void>("DELETE", planPath(slug, planId)))
                    .finally(() => void queryClient.invalidateQueries({ queryKey: listKey, exact: true }))
                queryClient.removeQueries({ queryKey: planKeyOf(slug, planId), exact: true })
            },
            restore: async (planId: string) => {
                await send("POST", `${planPath(slug, planId)}/restore`)
                reload(planId)
            },
            addItem: (planId: string, item: NewPlanItem) =>
                save(
                    planId,
                    () => send("POST", `${planPath(slug, planId)}/items`, item),
                    (plan) => withItem(plan, item),
                ),
            changeItem: (planId: string, itemId: string, change: PlanItemChange) =>
                save(
                    planId,
                    () => send("PATCH", itemPath(planId, itemId), change),
                    (plan) => changeItem(plan, itemId, change),
                ),
            removeItem: async (
                planId: string,
                itemId: string,
                known?: KnownItem,
            ): Promise<boolean | "kept" | "unanswered"> => {
                let special: "kept" | "unanswered" | undefined
                const isSaved = await save(
                    planId,
                    async () => {
                        try {
                            const plan = await send("DELETE", itemPath(planId, itemId), { known })
                            const items = [...plan.epics, ...plan.issues]
                            if (items.some(({ plan_item_id }) => plan_item_id === itemId)) special = "kept"
                            return plan
                        } catch (failure) {
                            if (!isRefusal(failure)) special = "unanswered"
                            throw failure
                        }
                    },
                    (plan) => removeItem(plan, itemId),
                )
                return special ?? isSaved
            },
            restoreItem: (planId: string, itemId: string, expected?: (plan: PlanView) => PlanView) =>
                save(planId, () => send("POST", `${itemPath(planId, itemId)}/restore`), expected),
            createIssues: async (planId: string, input: CreateFromPlanInput) => {
                const create = () =>
                    send<PlanView & { batch: CreateBatch }>("POST", `${planPath(slug, planId)}/create`, input)
                // Create saves the chosen decisions as memories, so it is not sent when the last change of a fact failed.
                const { batch, ...plan } = await factRequests.sendAfterSaves(factsPath(slug, planId), () =>
                    planRequests.sendAfterSaves(queueKey(slug, planId), create),
                )
                showPlan(plan)
                return batch
            },
            undoCreate: async (planId: string, batch: number) => {
                try {
                    const { kept, ...plan } = await planRequests.sendAfterSaves(queueKey(slug, planId), () =>
                        send<PlanView & { kept: string[] }>("POST", `${planPath(slug, planId)}/create/undo`, { batch }),
                    )
                    showPlan(plan)
                    if (kept.length > 0) toast.add({ title: `Kept ${kept.join(", ")}: changed since Create` })
                } catch (failure) {
                    reload(planId)
                    toast.add({ title: apiErrorMessage(failure), type: "error" })
                }
            },
            undoReply: async (planId: string, changeId: string) => {
                const path = `${planPath(slug, planId)}/replies/${encodeURIComponent(changeId)}/undo`
                try {
                    return await planRequests.sendAfterSaves(queueKey(slug, planId), () =>
                        send<UndoneReply>("POST", path),
                    )
                } finally {
                    reload(planId)
                    void queryClient.invalidateQueries({ queryKey: workspaceQueryKey(slug, "plan_changes", planId) })
                }
            },
        }
    }, [slug, getToken, queryClient])
}
