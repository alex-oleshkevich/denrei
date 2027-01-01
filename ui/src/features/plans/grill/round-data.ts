import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"
import { planPath } from "../plans-data"

export const ANSWER_MAX_LENGTH = 480

export type RoundQuestion = {
    plan_item_id: string
    question: string
    options: { label: string; hint?: string }[]
    /** The index of the option that the agent would take. */
    recommended: number
    answer: string | null
}

/** `recommended` answers the open questions with the recommended option, and `draft` leaves them open. */
export type RoundEnd = "answered" | "recommended" | "draft"

const NO_QUESTIONS: RoundQuestion[] = []

/** The questions of the agent that wait for a person. They are facts, so every tab shows the same. */
export function usePlanRound(slug: string, planId: string | undefined) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const path = `${planPath(slug, planId ?? "")}/round`
    // Only the key of the query comes from the first name. The questions change with the facts.
    const { data } = useLiveFetch(slug, ["plan_round", "plan_facts"], planId, () =>
        api<RoundQuestion[]>("GET", path, undefined, getToken),
    )

    const actions = useMemo(() => {
        const queryKey = workspaceQueryKey(slug, "plan_round", planId ?? "")
        const show = async (questions: RoundQuestion[]) => {
            await queryClient.cancelQueries({ queryKey, exact: true })
            queryClient.setQueryData(queryKey, questions)
        }
        /** After a refusal the round on the server is another one, so it shows. */
        const orShowNew = async (send: () => Promise<void>) => {
            try {
                await send()
            } catch (error) {
                void queryClient.invalidateQueries({ queryKey, exact: true })
                throw error
            }
        }

        return {
            answer: ({ plan_item_id, question }: RoundQuestion, answer: string) => {
                const url = `${path}/${encodeURIComponent(plan_item_id)}`
                return orShowNew(async () =>
                    show(await api<RoundQuestion[]>("POST", url, { answer, question }, getToken)),
                )
            },
            /** `questions` is the round that the person saw. The server refuses another one. */
            end: (end: RoundEnd, questions: readonly RoundQuestion[]) =>
                orShowNew(async () => {
                    await api<void>("POST", path, { end, questions }, getToken)
                    await show([])
                }),
        }
    }, [slug, planId, path, getToken, queryClient])

    return { questions: data ?? NO_QUESTIONS, ...actions }
}
