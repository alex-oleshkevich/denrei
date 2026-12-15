import { OptionRow, OptionsPopover } from "@denrei/kit/components/app/options-popover"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { ListFilter } from "lucide-react"
import { memo } from "react"
import { EPIC_TAB_ITEMS, type EpicsSearch, NO_LEAD } from "./epics-search"

export type EpicFiltersProps = {
    search: EpicsSearch
    people: readonly PersonOption[]
    onSearchChange: (next: EpicsSearch) => void
}

export const EpicFilters = memo(function EpicFilters({ search, people, onSearchChange }: EpicFiltersProps) {
    return (
        <OptionsPopover
            label="Filters"
            icon={<ListFilter className={search.state || search.lead ? "text-brand" : undefined} />}
        >
            <OptionRow label="Status">
                <OptionSelect
                    label="Status"
                    value={search.state ?? "active"}
                    options={EPIC_TAB_ITEMS}
                    onChange={(value) =>
                        onSearchChange({
                            ...search,
                            state: value === "active" ? undefined : (value as EpicsSearch["state"]),
                        })
                    }
                />
            </OptionRow>
            <OptionRow label="Lead">
                <OptionSelect
                    label="Lead"
                    value={search.lead ?? "all"}
                    options={[
                        { value: "all", label: "All" },
                        { value: NO_LEAD, label: "No lead" },
                        ...people.map((person) => ({ value: person.id, label: person.name })),
                    ]}
                    onChange={(value) => onSearchChange({ ...search, lead: value === "all" ? undefined : value })}
                />
            </OptionRow>
        </OptionsPopover>
    )
})
