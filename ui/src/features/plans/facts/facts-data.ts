import { toast } from "@denrei/kit/components/ui/toast"
import { safeUrl } from "@denrei/kit/lib/safe-url"
import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { type ApiMethod, api, apiErrorMessage } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
import { createSaveQueue } from "@/lib/live/save-queue"
import { workspaceQueryKey } from "@/lib/live/sync"
import { planPath } from "../plans-data"

/** With room for the answer that a question gets. */
export const FACT_MAX_LENGTH = 1000

export const FACT_KINDS = ["decision", "constraint", "user", "metric", "risk", "question"] as const
export type FactKind = (typeof FACT_KINDS)[number]

export type FactSource = { entry_id: string; session_id: string; label: string } | { url: string; title: string }

export type PlanFact = {
    plan_item_id: string
    kind: FactKind
    text: string
    is_pinned: boolean
    source: FactSource | null
    /** For a question: the draft issues that wait for its answer. */
    issue_item_ids?: string[]
    is_saved_as_memory: boolean
    created_at: string
}

/** The web page a fact came from. The address is text from outside, so anything but http and https is left out. */
export const sourceUrl = (source: FactSource | null) =>
    source && "url" in source && /^https?:\/\//i.test(source.url) ? safeUrl(source.url) : undefined

export type NewFact = Pick<PlanFact, "plan_item_id" | "kind" | "text">
export type FactChange = Partial<Pick<PlanFact, "kind" | "text" | "is_pinned">>

/** The facts under each kind that has some. Pinned facts come first. */
export const groupFacts = (facts: readonly PlanFact[]) =>
    FACT_KINDS.map((kind) => ({
        kind,
        facts: facts.filter((fact) => fact.kind === kind).sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned)),
    })).filter((group) => group.facts.length > 0)

export const withFact = (facts: readonly PlanFact[], fact: NewFact): PlanFact[] => [
    ...facts,
    { ...fact, is_pinned: false, source: null, is_saved_as_memory: false, created_at: new Date().toISOString() },
]

export const changeFact = (facts: readonly PlanFact[], plan_item_id: string, change: FactChange) =>
    facts.map((fact) => (fact.plan_item_id === plan_item_id ? { ...fact, ...change } : fact))

export const withoutFact = (facts: readonly PlanFact[], plan_item_id: string) =>
    facts.filter((fact) => fact.plan_item_id !== plan_item_id)

// One request at a time per plan, so the server gets the changes in the order the person made them.
const factRequests = createSaveQueue<PlanFact[]>({ waitsForConnection: true })

export function usePlanFacts(slug: string, planId: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const path = `${planPath(slug, planId)}/facts`
    const query = useLiveFetch(slug, "plan_facts", planId, async () => {
        // Between two saves the server still has the older facts.
        await factRequests.settled(path)
        return api<PlanFact[]>("GET", path, undefined, getToken)
    })

    const actions = useMemo(() => {
        const queryKey = workspaceQueryKey(slug, "plan_facts", planId)

        // Resolves false after a toast when the change did not go through.
        const save = async (
            method: ApiMethod,
            url: string,
            body: unknown,
            expected: (facts: PlanFact[]) => PlanFact[] = (facts) => facts,
        ) => {
            const before = queryClient.getQueryData<PlanFact[]>(queryKey)
            const saving = factRequests.saveInOrder(path, () => api<PlanFact[]>(method, url, body, getToken))
            void queryClient.cancelQueries({ queryKey, exact: true })
            if (before) queryClient.setQueryData(queryKey, expected(before))
            const shown = queryClient.getQueryData(queryKey)

            try {
                const facts = await saving
                if (factRequests.isLatestSave(path, saving)) queryClient.setQueryData(queryKey, facts)
                return true
            } catch (failure) {
                if (before && queryClient.getQueryData(queryKey) === shown) queryClient.setQueryData(queryKey, before)
                void queryClient.invalidateQueries({ queryKey, exact: true })
                toast.add({ title: apiErrorMessage(failure), type: "error" })
                return false
            }
        }

        const factPath = (plan_item_id: string) => `${path}/${encodeURIComponent(plan_item_id)}`

        return {
            add: (fact: NewFact) => save("POST", path, fact, (facts) => withFact(facts, fact)),
            change: (plan_item_id: string, change: FactChange) =>
                save("PATCH", factPath(plan_item_id), change, (facts) => changeFact(facts, plan_item_id, change)),
            remove: async (plan_item_id: string, onUndo: () => void) => {
                const isRemoved = await save("DELETE", factPath(plan_item_id), undefined, (facts) =>
                    withoutFact(facts, plan_item_id),
                )
                if (!isRemoved) return
                toast.add({
                    title: "Deleted the fact",
                    actionProps: {
                        children: "Undo",
                        onClick: () => {
                            onUndo()
                            void save("POST", `${factPath(plan_item_id)}/restore`, {})
                        },
                    },
                })
            },
        }
    }, [slug, planId, path, getToken, queryClient])

    return {
        facts: query.data,
        isLoading: query.isLoading,
        error: query.isError ? "Check your connection and try again." : undefined,
        retry: () => void query.refetch(),
        ...actions,
    }
}
