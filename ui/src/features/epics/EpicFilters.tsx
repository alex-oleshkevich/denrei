import { OptionRow, OptionsPopover } from "@denrei/kit/components/app/options-popover"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { inputClass } from "@denrei/kit/components/app/settings/controls"
import { cn } from "@denrei/kit/lib/utils"
import { ListFilter } from "lucide-react"
import { memo } from "react"
import { EPIC_TAB_ITEMS, type EpicsSearch, NO_LEAD } from "./epics-search"

export type EpicFiltersProps = {
    search: EpicsSearch
    people: readonly PersonOption[]
    onSearchChange: (next: EpicsSearch) => void
}

const selectClass = cn(inputClass, "w-auto")

export const EpicFilters = memo(function EpicFilters({ search, people, onSearchChange }: EpicFiltersProps) {
    return (
        <OptionsPopover label="Filters" icon={<ListFilter />}>
            <OptionRow label="Status">
                <select
                    aria-label="Status"
                    value={search.state ?? "all"}
                    onChange={(event) => {
                        const value = event.target.value
                        onSearchChange({
                            ...search,
                            state: value === "all" ? undefined : (value as EpicsSearch["state"]),
                        })
                    }}
                    className={selectClass}
                >
                    {EPIC_TAB_ITEMS.map((item) => (
                        <option key={item.value} value={item.value}>
                            {item.label}
                        </option>
                    ))}
                </select>
            </OptionRow>
            <OptionRow label="Lead">
                <select
                    aria-label="Lead"
                    value={search.lead ?? "all"}
                    onChange={(event) =>
                        onSearchChange({
                            ...search,
                            lead: event.target.value === "all" ? undefined : event.target.value,
                        })
                    }
                    className={selectClass}
                >
                    <option value="all">All</option>
                    <option value={NO_LEAD}>No lead</option>
                    {people.map((person) => (
                        <option key={person.id} value={person.id}>
                            {person.name}
                        </option>
                    ))}
                </select>
            </OptionRow>
        </OptionsPopover>
    )
})
