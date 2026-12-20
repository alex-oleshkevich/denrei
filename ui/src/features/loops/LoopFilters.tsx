import { OptionRow, OptionsPopover } from "@denrei/kit/components/app/options-popover"
import { OptionSelect, type SelectOption } from "@denrei/kit/components/app/settings/select"
import { ListFilter } from "lucide-react"
import { memo } from "react"
import { LOOP_TAB_ITEMS, type LoopStatusFilter, type LoopsSearch, tabOf, withTab } from "./loops-search"

const STATUS_OPTIONS: readonly SelectOption<LoopStatusFilter | "all">[] = [
    { value: "all", label: "All" },
    { value: "on", label: "On" },
    { value: "off", label: "Off" },
]

export type LoopFiltersProps = { search: LoopsSearch; onSearchChange: (next: LoopsSearch) => void }

export const LoopFilters = memo(function LoopFilters({ search, onSearchChange }: LoopFiltersProps) {
    return (
        <OptionsPopover label="Filters" icon={<ListFilter className={search.status ? "text-brand" : undefined} />}>
            <OptionRow label="Owner">
                <OptionSelect
                    label="Owner"
                    value={tabOf(search)}
                    options={LOOP_TAB_ITEMS}
                    onChange={(tab) => onSearchChange(withTab(search, tab))}
                />
            </OptionRow>
            <OptionRow label="Status">
                <OptionSelect
                    label="Status"
                    value={search.status ?? "all"}
                    options={STATUS_OPTIONS}
                    onChange={(status) => onSearchChange({ ...search, status: status === "all" ? undefined : status })}
                />
            </OptionRow>
        </OptionsPopover>
    )
})
