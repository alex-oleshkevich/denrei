import { useCallback, useState } from "react"

const NO_COLLAPSED: ReadonlySet<string> = new Set()

export function useCollapsedGroups(groups: readonly { group_id: string }[]) {
    const [collapsed, setCollapsed] = useState(NO_COLLAPSED)
    const toggleGroup = useCallback((groupId: string) => {
        setCollapsed((previous) => {
            const next = new Set(previous)
            if (!next.delete(groupId)) next.add(groupId)
            return next
        })
    }, [])
    const setAllCollapsed = useCallback(
        (collapse: boolean) => setCollapsed(collapse ? new Set(groups.map((group) => group.group_id)) : NO_COLLAPSED),
        [groups],
    )
    return { collapsed, toggleGroup, setAllCollapsed }
}
