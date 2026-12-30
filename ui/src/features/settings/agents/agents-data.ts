import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { useAgentChoices } from "@/features/sessions"
import { api } from "@/lib/api"
import { liveSync, useLiveFetch } from "@/lib/live"
import type { WorkspaceMemberData } from "../members/MembersSection"
import { useAgentPresence } from "../runners/runners-data"

export type ProviderInput = { name: string; kind: string; api_key: string; base_url?: string }
export type Provider = Omit<ProviderInput, "api_key" | "base_url"> & { provider_id: string; base_url: string | null }
export type AgentSettings = {
    provider_id: string | null
    model: string | null
    effort: string | null
    can_read_code: boolean
}

export function workspaceAgents(members: readonly WorkspaceMemberData[]) {
    return members
        .filter((member) => member.kind === "agent" && member.status === "active")
        .map(({ user_id, name }) => ({ user_id, name }))
}

export function useAgents(slug: string, canManage: boolean) {
    const { getToken } = useAuthAdapter()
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

    return {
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
        onReplaceKey: (id: string, api_key: string) =>
            api("PUT", `${path}/ai-providers/${id}/key`, { api_key }, getToken),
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
