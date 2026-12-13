import { OptionRow, OptionsPopover } from "@denrei/kit/components/app/options-popover"
import { OptionSelect, type SelectOption } from "@denrei/kit/components/app/settings/select"
import { ListFilter } from "lucide-react"
import { memo, useMemo } from "react"
import type { ProjectData } from "@/features/projects"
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
    projects: readonly ProjectData[]
    search: SessionsSearch
    isProjectScoped?: boolean
    onSearchChange: (next: SessionsSearch) => void
}

export const SessionFilters = memo(function SessionFilters({
    sessions,
    projects,
    search,
    isProjectScoped,
    onSearchChange,
}: SessionFiltersProps) {
    const projectOptions = useMemo(
        () => [
            ALL_OPTION,
            { value: NO_PROJECT, label: "No project" },
            ...projects.map(({ key, name }) => ({ value: key, label: name })),
        ],
        [projects],
    )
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
            {!isProjectScoped && (
                <OptionRow label="Project">
                    <OptionSelect
                        label="Project"
                        value={search.project ?? ALL}
                        options={projectOptions}
                        onChange={(project) => onSearchChange({ ...search, project: unsetIfAll(project) })}
                    />
                </OptionRow>
            )}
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
