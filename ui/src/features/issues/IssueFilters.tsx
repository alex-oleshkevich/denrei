import { OptionRow, OptionsPopover } from "@denrei/kit/components/app/options-popover"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { ListFilter } from "lucide-react"
import { memo } from "react"
import { UNASSIGNED } from "./issue-groups"
import { PRIORITY_LABELS } from "./issue-icons"
import type { WorkspaceLabel } from "./labels-data"
import { ISSUE_TAB_ITEMS, type IssueTab, type IssueViewSearch } from "./view-search"

export type IssueFiltersProps = {
    search: IssueViewSearch
    onSearchChange: (next: IssueViewSearch) => void
    people: readonly PersonOption[]
    labels: readonly WorkspaceLabel[]
}

type FilterSelectProps = {
    label: string
    value: string | undefined
    onChange: (value: string | undefined) => void
    options: readonly { value: string; label: string }[]
}

function FilterSelect({ label, value, onChange, options }: FilterSelectProps) {
    const isOffered = value === undefined || options.some((option) => option.value === value)
    const shown = isOffered ? options : [...options, { value, label: "Unavailable" }]
    return (
        <OptionRow label={label}>
            <OptionSelect
                label={label}
                value={value ?? "all"}
                options={shown}
                onChange={(next) => onChange(next === "all" ? undefined : next)}
            />
        </OptionRow>
    )
}

const ALL = { value: "all", label: "All" }
const PRIORITY_OPTIONS = [ALL, ...PRIORITY_LABELS.map((label, priority) => ({ value: String(priority), label }))]

export const IssueFilters = memo(function IssueFilters({ search, onSearchChange, people, labels }: IssueFiltersProps) {
    const set = (next: Partial<IssueViewSearch>) => onSearchChange({ ...search, ...next })
    const isFiltered =
        search.tab !== undefined ||
        search.assignee !== undefined ||
        search.priority !== undefined ||
        search.label !== undefined
    return (
        <OptionsPopover label="Filters" icon={<ListFilter className={isFiltered ? "text-brand" : undefined} />}>
            <OptionRow label="Status">
                <OptionSelect
                    label="Status"
                    value={search.tab ?? "active"}
                    options={ISSUE_TAB_ITEMS}
                    onChange={(tab) => set({ tab: tab === "active" ? undefined : (tab as IssueTab) })}
                />
            </OptionRow>
            <FilterSelect
                label="Assignee"
                value={search.assignee}
                onChange={(assignee) => set({ assignee })}
                options={[
                    ALL,
                    { value: UNASSIGNED, label: "No assignee" },
                    ...people.map((person) => ({ value: person.id, label: person.name })),
                ]}
            />
            <FilterSelect
                label="Priority"
                value={search.priority === undefined ? undefined : String(search.priority)}
                onChange={(priority) => set({ priority: priority === undefined ? undefined : Number(priority) })}
                options={PRIORITY_OPTIONS}
            />
            <FilterSelect
                label="Label"
                value={search.label}
                onChange={(label) => set({ label })}
                options={[
                    ALL,
                    ...labels
                        .filter((label) => !label.archived_at || label.label_id === search.label)
                        .map(({ label_id, name }) => ({ value: label_id, label: name })),
                ]}
            />
        </OptionsPopover>
    )
})
