import { OptionRow, OptionsPopover } from "@denrei/kit/components/app/options-popover"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Button } from "@denrei/kit/components/ui/button"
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
    LAYOUTS,
    ORDER_BY,
    type OrderBy,
} from "./view-search"

const groupByLabel: Record<GroupBy, string> = {
    status: "Status",
    assignee: "Assignee",
    priority: "Priority",
    label: "Label",
    epic: "Epic",
    release: "Release",
    app: "App",
    none: "No grouping",
}
const orderByLabel: Record<OrderBy, string> = { priority: "Priority", updated: "Last updated", created: "Created" }
const GROUP_BY_OPTIONS = GROUP_BY.map((value) => ({ value, label: groupByLabel[value] }))
const ORDER_BY_OPTIONS = ORDER_BY.map((value) => ({ value, label: orderByLabel[value] }))
const propertyLabel: Record<DisplayProperty, string> = {
    labels: "Labels",
    release: "Release",
    app: "App",
    pull_request: "Pull request",
    spend: "Spend",
    updated: "Updated",
}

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
            <fieldset className="min-w-0 md:hidden">
                <legend className="sr-only">Layout</legend>
                <OptionRow label="Layout">
                    <span className="flex items-center gap-controls-1">
                        {LAYOUTS.map((layout) => (
                            <Button
                                key={layout}
                                variant="toggle"
                                size="sm"
                                aria-pressed={(search.layout ?? "list") === layout}
                                onClick={() => onChange({ ...search, layout: layout === "list" ? undefined : layout })}
                            >
                                {layout === "list" ? "List" : "Board"}
                            </Button>
                        ))}
                    </span>
                </OptionRow>
            </fieldset>
            <OptionRow label="Grouping">
                <OptionSelect
                    label="Grouping"
                    value={groupBy}
                    options={GROUP_BY_OPTIONS}
                    onChange={(next) => onChange({ ...search, groupBy: next })}
                />
            </OptionRow>
            <OptionRow label="Ordering">
                <OptionSelect
                    label="Ordering"
                    value={orderBy}
                    options={ORDER_BY_OPTIONS}
                    onChange={(next) => onChange({ ...search, orderBy: next })}
                />
            </OptionRow>
            {/* biome-ignore lint/a11y/noLabelWithoutControl: Base UI Switch renders the control inside the label */}
            <label className="press-row block">
                <OptionRow label="Show completed issues">
                    <Switch
                        size="sm"
                        checked={search.completed !== false}
                        onCheckedChange={(checked) => onChange({ ...search, completed: checked ? undefined : false })}
                    />
                </OptionRow>
            </label>
            <div className="flex flex-col gap-2 border-line-primary border-t pt-3">
                <span className="text-fg-tertiary text-meta">Display properties</span>
                <div className="flex flex-wrap gap-controls-1.5">
                    {DISPLAY_PROPERTIES.map((property) => {
                        const shown = !hide.includes(property)
                        return (
                            <button
                                key={property}
                                type="button"
                                aria-pressed={shown}
                                onClick={() => toggleProperty(property)}
                                className={cn(
                                    "press-shrink h-control rounded-md border px-2.5 font-medium text-meta transition-colors duration-150 hover:duration-0",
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
