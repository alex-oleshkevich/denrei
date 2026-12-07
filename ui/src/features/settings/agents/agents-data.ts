import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api } from "@/lib/api"
import { liveSync } from "@/lib/live"
import { useWorkspaceMembers } from "../members/members-data"

export function useAgents(slug: string) {
    const { getToken } = useAuthAdapter()
    const { members, isLoading, error } = useWorkspaceMembers(slug)

    return {
        agents: useMemo(() => members.filter((member) => member.kind === "agent"), [members]),
        isLoading,
        error: error ? "Could not load agents. Try again." : undefined,
        onRemove: (user_id: string) =>
            liveSync.confirmed(() =>
                api("DELETE", `/api/workspaces/${encodeURIComponent(slug)}/agents/${user_id}`, undefined, getToken),
            ),
    }
}
