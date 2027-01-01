import { OptionRow, OptionsPopover } from "@denrei/kit/components/app/options-popover"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { ListFilter } from "lucide-react"
import { memo } from "react"
import { EPIC_TAB_ITEMS, type EpicOrder, type EpicsSearch, NO_LEAD } from "./epics-search"

const ORDER_OPTIONS: readonly { value: EpicOrder; label: string }[] = [
    { value: "target", label: "Target date" },
    { value: "name", label: "Name" },
    { value: "progress", label: "Progress" },
]

export type EpicFiltersProps = {
    search: EpicsSearch
    people: readonly PersonOption[]
    onSearchChange: (next: EpicsSearch) => void
}

export const EpicFilters = memo(function EpicFilters({ search, people, onSearchChange }: EpicFiltersProps) {
    // Phones have no column header to sort from. The trash always shows the last deleted first.
    const canOrder = useIsMobile() && search.state !== "trashed"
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
            {canOrder && (
                <OptionRow label="Order by">
                    <OptionSelect
                        label="Order by"
                        value={search.orderBy ?? "target"}
                        options={ORDER_OPTIONS}
                        onChange={(value) =>
                            onSearchChange({
                                ...search,
                                orderBy: value === "target" ? undefined : (value as EpicsSearch["orderBy"]),
                            })
                        }
                    />
                </OptionRow>
            )}
        </OptionsPopover>
    )
})
