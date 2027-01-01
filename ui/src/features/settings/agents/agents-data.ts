import { type UseQueryOptions, useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { type RunnerChoice, useAgentChoices } from "@/features/sessions"
import { api } from "@/lib/api"
import { liveSync, useLiveFetch } from "@/lib/live"
import type { WorkspaceMemberData } from "../members/MembersSection"
import { useAgentPresence } from "../runners/runners-data"

const MODELS_STALE_MS = 5 * 60 * 1000

export type ProviderInput = { name: string; kind: string; api_key: string; base_url?: string }
export type Provider = Omit<ProviderInput, "api_key" | "base_url"> & { provider_id: string; base_url: string | null }
export type AgentSettings = {
    provider_id: string | null
    model: string | null
    effort: string | null
    can_read_code: boolean
    /** The provider and address that new code access is given for. */
    code_provider_id?: string | null
    code_base_url?: string | null
}

export type ProviderModels = (providerId: string) => UseQueryOptions<RunnerChoice["models"]>

export function workspaceAgents(members: readonly WorkspaceMemberData[]) {
    return members
        .filter((member) => member.kind === "agent" && member.status === "active")
        .map(({ user_id, name }) => ({ user_id, name }))
}

export function useAgents(slug: string, canManage: boolean) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const { agents, agentsState } = useAgentChoices(slug)
    const presence = useAgentPresence(slug)
    const path = `/api/workspaces/${encodeURIComponent(slug)}`
    const scope = canManage ? "" : undefined
    const providers = useLiveFetch(slug, ["ai_providers", "agent_settings", "workspace_members"], scope, () =>
        api<Provider[]>("GET", `${path}/ai-providers`, undefined, getToken),
    )
    const settings = useLiveFetch(slug, ["agent_settings", "workspace_members"], scope, () =>
        api<(AgentSettings & { agent_id: string })[]>("GET", `${path}/agent-settings`, undefined, getToken),
    )

    const providerModels: ProviderModels = (providerId) => ({
        queryKey: ["provider-models", slug, providerId],
        queryFn: () =>
            api<RunnerChoice["models"]>("GET", `${path}/ai-providers/${providerId}/models`, undefined, getToken),
        retry: false,
        staleTime: MODELS_STALE_MS,
    })

    return {
        providerModels,
        agents: useMemo(
            () =>
                agents.map(({ user_id, ...agent }) => ({
                    user_id,
                    ...agent,
                    settings: canManage ? settings.data?.find((row) => row.agent_id === user_id) : undefined,
                    labels: presence.get(user_id)?.labels ?? [],
                    state: presence.get(user_id)?.state,
                })),
            [agents, presence, settings.data, canManage],
        ),
        isLoading: agentsState === "loading" || settings.isLoading || providers.isLoading,
        error:
            agentsState === "error" || settings.isError || providers.isError
                ? "Could not load agents. Try again."
                : undefined,
        providers: canManage ? (providers.data ?? []) : [],
        onAddProvider: async (input: ProviderInput) => {
            await api("POST", `${path}/ai-providers`, input, getToken)
            await providers.refetch()
        },
        onEditProvider: async (id: string, { name, base_url, api_key }: ProviderInput) => {
            const input = { name, base_url, api_key: api_key || undefined }
            await api("PATCH", `${path}/ai-providers/${id}`, input, getToken)
            // The old key's or URL's list, or its failure, must not stay.
            queryClient.removeQueries({ queryKey: providerModels(id).queryKey })
            await providers.refetch()
        },
        onCheckProvider: (id: string) => queryClient.fetchQuery({ ...providerModels(id), staleTime: 0 }),
        onDeleteProvider: async (providerId: string) => {
            await api("DELETE", `${path}/ai-providers/${providerId}`, undefined, getToken)
            await providers.refetch()
        },
        onEdit: async (agentId: string, input: AgentSettings) => {
            await api("PUT", `${path}/agents/${agentId}/settings`, input, getToken)
            await settings.refetch()
        },
        onCreate: async (name: string, input: AgentSettings) => {
            await liveSync.confirmed(() =>
                api("POST", `${path}/agents`, canManage ? { name, ...input } : { name }, getToken),
            )
        },
        onRemove: (user_id: string) =>
            liveSync.confirmed(() => api("DELETE", `${path}/agents/${user_id}`, undefined, getToken)),
    }
}
