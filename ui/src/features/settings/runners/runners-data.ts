import type { AgentState } from "@denrei/kit/components/app/presence"
import { useLiveQuery } from "@tanstack/react-db"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api, type TokenGetter } from "@/lib/api"
import { collectionCache, createWorkspaceCollection, liveSync } from "@/lib/live"

export type RunnerData = {
    runner_id: string
    name: string
    agent_user_id: string
    agent_name: string
    labels: Record<string, string>
    agent_info: { name: string; title: string | null; version: string | null } | null
    state: AgentState
    status_reason: string | null
    status_changed_at: string
}

export type AgentPresenceData = { state: AgentState; labels: readonly string[] }

const STATE_ORDER: readonly AgentState[] = ["disconnected", "idle", "starting", "working", "asking"]

export function createRunnerCollection(slug: string, getToken: TokenGetter) {
    return createWorkspaceCollection<RunnerData>({
        slug,
        model: "runners",
        queryFn: () =>
            api<RunnerData[]>("GET", `/api/workspaces/${encodeURIComponent(slug)}/runners`, undefined, getToken),
        getKey: (runner) => runner.runner_id,
        onDelete: async ({ transaction }) => {
            await Promise.all(
                transaction.mutations.map(({ key }) =>
                    liveSync.confirmed(() =>
                        api(
                            "DELETE",
                            `/api/workspaces/${encodeURIComponent(slug)}/runners/${key}`,
                            undefined,
                            getToken,
                        ),
                    ),
                ),
            )
        },
    })
}

const runnerCollections = collectionCache((collection: ReturnType<typeof createRunnerCollection>) => collection)

export function useRunners(slug: string) {
    const { getToken } = useAuthAdapter()
    const collection = runnerCollections(slug, () => createRunnerCollection(slug, getToken))
    const query = useLiveQuery(collection)
    return {
        runners: query.data,
        isLoading: query.isLoading,
        error: query.isLoadingError || query.isSyncError ? "Could not load runners. Try again." : undefined,
        onRetry: () =>
            void (query.isLoadingError ? collection.reload() : collection.utils.refetch()).catch(() => undefined),
        onDelete: (runner_id: string) => void collection.delete(runner_id),
    }
}

export function presenceByAgent(runners: readonly RunnerData[]): Map<string, AgentPresenceData> {
    const byAgent = new Map<string, RunnerData[]>()
    for (const runner of runners)
        byAgent.set(runner.agent_user_id, [...(byAgent.get(runner.agent_user_id) ?? []), runner])

    return new Map(
        [...byAgent].map(([agent_user_id, agentRunners]) => [
            agent_user_id,
            {
                state: agentRunners.reduce<AgentState>(
                    (most, { state }) => (STATE_ORDER.indexOf(state) > STATE_ORDER.indexOf(most) ? state : most),
                    "disconnected",
                ),
                labels: [
                    ...new Set(
                        agentRunners.flatMap(({ labels }) => Object.entries(labels).map(([k, v]) => `${k}=${v}`)),
                    ),
                ].sort(),
            },
        ]),
    )
}

export function useAgentPresence(slug: string) {
    const { runners } = useRunners(slug)
    return useMemo(() => presenceByAgent(runners), [runners])
}
