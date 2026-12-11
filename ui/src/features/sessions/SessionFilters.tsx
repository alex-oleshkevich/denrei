import { OptionRow, OptionsPopover } from "@denrei/kit/components/app/options-popover"
import { OptionSelect, type SelectOption } from "@denrei/kit/components/app/settings/select"
import { ListFilter } from "lucide-react"
import { memo, useMemo } from "react"
import type { MemberRef, SessionSummary } from "./sessions-data"
import { NO_PROJECT, SESSION_TAB_ITEMS, type SessionsSearch, tabOf, withTab } from "./sessions-search"

const ALL = "all"
const ALL_OPTION: SelectOption<string> = { value: ALL, label: "All" }

const unsetIfAll = (value: string) => (value === ALL ? undefined : value)

const memberOptions = (members: readonly MemberRef[]): SelectOption<string>[] => [
    ALL_OPTION,
    ...[...new Map(members.map((member) => [member.user_id, member])).values()].map(({ user_id, name }) => ({
        value: user_id,
        label: name,
    })),
]

export type SessionFiltersProps = {
    sessions: readonly SessionSummary[]
    search: SessionsSearch
    onSearchChange: (next: SessionsSearch) => void
}

export const SessionFilters = memo(function SessionFilters({ sessions, search, onSearchChange }: SessionFiltersProps) {
    const projectOptions = useMemo(() => {
        const keys = [...new Set(sessions.flatMap(({ project }) => (project ? [project.key] : [])))]
        return [
            ALL_OPTION,
            ...(sessions.some(({ project }) => project === null) ? [{ value: NO_PROJECT, label: "No project" }] : []),
            ...keys.map((key) => ({ value: key, label: key })),
        ]
    }, [sessions])
    const agentOptions = useMemo(
        () => memberOptions(sessions.flatMap(({ agent }) => (agent ? [agent] : []))),
        [sessions],
    )
    const startedByOptions = useMemo(
        () => memberOptions(sessions.flatMap(({ started_by }) => (started_by ? [started_by] : []))),
        [sessions],
    )

    return (
        <OptionsPopover label="Filters" icon={<ListFilter />}>
            <OptionRow label="Status">
                <OptionSelect
                    label="Status"
                    value={tabOf(search)}
                    options={SESSION_TAB_ITEMS}
                    onChange={(tab) => onSearchChange(withTab(search, tab))}
                />
            </OptionRow>
            <OptionRow label="Project">
                <OptionSelect
                    label="Project"
                    value={search.project ?? ALL}
                    options={projectOptions}
                    onChange={(project) => onSearchChange({ ...search, project: unsetIfAll(project) })}
                />
            </OptionRow>
            <OptionRow label="Agent">
                <OptionSelect
                    label="Agent"
                    value={search.agent ?? ALL}
                    options={agentOptions}
                    onChange={(agent) => onSearchChange({ ...search, agent: unsetIfAll(agent) })}
                />
            </OptionRow>
            <OptionRow label="Started by">
                <OptionSelect
                    label="Started by"
                    value={search.started_by ?? ALL}
                    options={startedByOptions}
                    onChange={(started_by) => onSearchChange({ ...search, started_by: unsetIfAll(started_by) })}
                />
            </OptionRow>
        </OptionsPopover>
    )
})
