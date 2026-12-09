import { OptionRow, OptionsPopover } from "@denrei/kit/components/app/options-popover"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { inputClass } from "@denrei/kit/components/app/settings/controls"
import { cn } from "@denrei/kit/lib/utils"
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
    return (
        <OptionRow label={label}>
            <select
                aria-label={label}
                className={cn(inputClass, "w-auto")}
                value={value ?? "all"}
                onChange={(event) => onChange(event.target.value === "all" ? undefined : event.target.value)}
            >
                {options.map((option) => (
                    <option key={option.value} value={option.value}>
                        {option.label}
                    </option>
                ))}
            </select>
        </OptionRow>
    )
}

const ALL = { value: "all", label: "All" }
const PRIORITY_OPTIONS = [ALL, ...PRIORITY_LABELS.map((label, priority) => ({ value: String(priority), label }))]

export const IssueFilters = memo(function IssueFilters({ search, onSearchChange, people, labels }: IssueFiltersProps) {
    const set = (next: Partial<IssueViewSearch>) => onSearchChange({ ...search, ...next })
    return (
        <OptionsPopover label="Filters" icon={<ListFilter />}>
            <FilterSelect
                label="Status"
                value={search.tab}
                onChange={(tab) => set({ tab: tab as IssueTab | undefined })}
                options={ISSUE_TAB_ITEMS}
            />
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
                        .filter((label) => !label.archived_at)
                        .map(({ label_id, name }) => ({ value: label_id, label: name })),
                ]}
            />
        </OptionsPopover>
    )
})
