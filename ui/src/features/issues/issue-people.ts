import { hueFor } from "@denrei/kit/components/app/initial-mark"
import { useMemo } from "react"
import { useAgentPresence, useWorkspaceMembers } from "@/features/settings"

export function useWorkspacePeople(slug: string) {
    const { members, isLoading } = useWorkspaceMembers(slug)
    const presence = useAgentPresence(slug)
    const { people, assignable, agents } = useMemo(() => {
        const everyone = members.map((member) => ({
            person: {
                id: member.user_id,
                name: member.name,
                email: member.email,
                hue: hueFor(member.user_id),
                agent: member.kind === "agent",
            },
            isActive: member.status === "active",
            isAgent: member.kind === "agent",
        }))
        const active = everyone.filter(({ isActive }) => isActive)
        return {
            people: everyone.map(({ person }) => person),
            assignable: active.filter(({ isAgent }) => !isAgent).map(({ person }) => person),
            agents: active
                .filter(({ isAgent }) => isAgent)
                .map(({ person }) => ({ ...person, state: presence.get(person.id)?.state })),
        }
    }, [members, presence])
    return { people, assignable, agents, isLoading }
}
