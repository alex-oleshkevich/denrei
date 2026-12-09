import { OptionRow, OptionsPopover } from "@denrei/kit/components/app/options-popover"
import { inputClass } from "@denrei/kit/components/app/settings/controls"
import { Switch } from "@denrei/kit/components/ui/switch"
import { cn } from "@denrei/kit/lib/utils"
import { SlidersHorizontal } from "lucide-react"
import { memo } from "react"
import {
    DISPLAY_PROPERTIES,
    type DisplayProperty,
    GROUP_BY,
    type GroupBy,
    type IssueViewSearch,
    ORDER_BY,
    type OrderBy,
} from "./view-search"

const groupByLabel: Record<GroupBy, string> = {
    status: "Status",
    assignee: "Assignee",
    priority: "Priority",
    label: "Label",
    epic: "Epic",
    none: "No grouping",
}
const orderByLabel: Record<OrderBy, string> = { priority: "Priority", updated: "Last updated", created: "Created" }
const propertyLabel: Record<DisplayProperty, string> = { labels: "Labels", updated: "Updated" }

export type DisplayOptionsProps = {
    search: IssueViewSearch
    onChange: (next: IssueViewSearch) => void
}

export const DisplayOptions = memo(function DisplayOptions({ search, onChange }: DisplayOptionsProps) {
    const { groupBy = "status", orderBy = "priority", hide = [] } = search
    const toggleProperty = (property: DisplayProperty) => {
        const next = hide.includes(property) ? hide.filter((hidden) => hidden !== property) : [...hide, property]
        onChange({ ...search, hide: next.length > 0 ? next : undefined })
    }
    return (
        <OptionsPopover label="Display options" icon={<SlidersHorizontal />}>
            <OptionRow label="Grouping">
                <select
                    aria-label="Grouping"
                    className={cn(inputClass, "w-auto")}
                    value={groupBy}
                    onChange={(event) => onChange({ ...search, groupBy: event.target.value as GroupBy })}
                >
                    {GROUP_BY.map((value) => (
                        <option key={value} value={value}>
                            {groupByLabel[value]}
                        </option>
                    ))}
                </select>
            </OptionRow>
            <OptionRow label="Ordering">
                <select
                    aria-label="Ordering"
                    className={cn(inputClass, "w-auto")}
                    value={orderBy}
                    onChange={(event) => onChange({ ...search, orderBy: event.target.value as OrderBy })}
                >
                    {ORDER_BY.map((value) => (
                        <option key={value} value={value}>
                            {orderByLabel[value]}
                        </option>
                    ))}
                </select>
            </OptionRow>
            <OptionRow label="Show completed issues">
                <Switch
                    size="sm"
                    aria-label="Show completed issues"
                    checked={search.completed !== false}
                    onCheckedChange={(checked) => onChange({ ...search, completed: checked ? undefined : false })}
                />
            </OptionRow>
            <div className="flex flex-col gap-2 border-line-primary border-t pt-3">
                <span className="text-fg-tertiary text-meta">Display properties</span>
                <div className="flex flex-wrap gap-1.5">
                    {DISPLAY_PROPERTIES.map((property) => {
                        const shown = !hide.includes(property)
                        return (
                            <button
                                key={property}
                                type="button"
                                aria-pressed={shown}
                                onClick={() => toggleProperty(property)}
                                className={cn(
                                    "h-control rounded-full border px-3 font-medium text-meta transition-colors duration-150 hover:duration-0",
                                    shown
                                        ? "border-line-secondary bg-band text-fg-primary"
                                        : "border-line-primary text-fg-tertiary hover:text-fg-secondary",
                                )}
                            >
                                {propertyLabel[property]}
                            </button>
                        )
                    })}
                </div>
            </div>
        </OptionsPopover>
    )
})
