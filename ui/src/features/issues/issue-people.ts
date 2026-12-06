import { useMemo } from "react"
import { useWorkspaceMembers } from "@/features/settings"

export function useWorkspacePeople(slug: string) {
    const { members, isLoading } = useWorkspaceMembers(slug)
    const { people, assignable } = useMemo(() => {
        const everyone = members.map((member) => ({
            person: { id: member.user_id, name: member.name, email: member.email, hue: "indigo" as const },
            isActive: member.status === "active",
        }))
        return {
            people: everyone.map(({ person }) => person),
            assignable: everyone.filter(({ isActive }) => isActive).map(({ person }) => person),
        }
    }, [members])
    return { people, assignable, isLoading }
}
