import { Toolbar } from "@denrei/kit/components/app/chrome"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { ResponsiveTabs } from "@denrei/kit/components/app/responsive"
import { memo } from "react"
import { EpicFilters } from "./EpicFilters"
import { EPIC_TAB_ITEMS, type EpicsSearch } from "./epics-search"

export type EpicsToolbarProps = {
    search: EpicsSearch
    people: readonly PersonOption[]
    onSearchChange: (next: EpicsSearch) => void
}

export const EpicsToolbar = memo(function EpicsToolbar({ search, people, onSearchChange }: EpicsToolbarProps) {
    return (
        <Toolbar
            left={
                <ResponsiveTabs
                    items={EPIC_TAB_ITEMS}
                    value={search.state ?? "active"}
                    onChange={(state) =>
                        onSearchChange({
                            ...search,
                            state: state === "active" ? undefined : (state as EpicsSearch["state"]),
                        })
                    }
                    aria-label="Epic views"
                />
            }
            right={<EpicFilters search={search} people={people} onSearchChange={onSearchChange} />}
        />
    )
})
