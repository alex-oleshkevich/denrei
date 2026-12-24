import { OptionRow, OptionsPopover } from "@denrei/kit/components/app/options-popover"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { ListFilter } from "lucide-react"
import { memo } from "react"
import type { AppView } from "@/features/apps"
import { releaseLabel } from "@/features/releases/release-parts"
import type { ReleaseView } from "@/features/releases/releases-data"
import { NO_APP, NO_RELEASE, UNASSIGNED } from "./issue-groups"
import { PRIORITY_LABELS } from "./issue-icons"
import type { WorkspaceLabel } from "./labels-data"
import { hasIssueFilters, ISSUE_TAB_ITEMS, type IssueTab, type IssueViewSearch } from "./view-search"

export type IssueFiltersProps = {
    search: IssueViewSearch
    onSearchChange: (next: IssueViewSearch) => void
    people: readonly PersonOption[]
    labels: readonly WorkspaceLabel[]
    releases: readonly ReleaseView[]
    apps: readonly AppView[]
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

export const IssueFilters = memo(function IssueFilters({
    search,
    onSearchChange,
    people,
    labels,
    releases,
    apps,
}: IssueFiltersProps) {
    const set = (next: Partial<IssueViewSearch>) => onSearchChange({ ...search, ...next })
    const isFiltered = search.tab !== undefined || hasIssueFilters(search)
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
            <FilterSelect
                label="Release"
                value={search.release}
                onChange={(release) => set({ release })}
                options={[
                    ALL,
                    { value: NO_RELEASE, label: "No release" },
                    ...releases.map((release) => ({ value: release.release_id, label: releaseLabel(release) })),
                ]}
            />
            <FilterSelect
                label="App"
                value={search.app}
                onChange={(app) => set({ app })}
                options={[
                    ALL,
                    { value: NO_APP, label: "No app" },
                    ...apps.map(({ app_id, name }) => ({ value: app_id, label: name })),
                ]}
            />
        </OptionsPopover>
    )
})
