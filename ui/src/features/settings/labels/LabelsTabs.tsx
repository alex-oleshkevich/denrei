import { OptionRow, OptionsPopover } from "@denrei/kit/components/app/options-popover"
import { TabPills } from "@denrei/kit/components/app/responsive"
import { Switch } from "@denrei/kit/components/ui/switch"
import { ListFilter } from "lucide-react"
import { LABEL_TAB_ITEMS, type LabelsSearch } from "./labels-search"

export type LabelsTabsProps = { search: LabelsSearch; onSearchChange: (next: LabelsSearch) => void }

export function LabelsTabs({ search, onSearchChange }: LabelsTabsProps) {
    const isTrash = search.trashed === true
    const show = (trashed: boolean) => onSearchChange({ trashed: trashed || undefined })

    return (
        <div className="mb-3 flex items-center justify-between">
            <TabPills
                items={LABEL_TAB_ITEMS}
                value={isTrash ? "trashed" : "all"}
                onChange={(view) => show(view === "trashed")}
                aria-label="Label views"
            />
            <OptionsPopover label="Filters" icon={<ListFilter className={isTrash ? "text-brand" : undefined} />}>
                <OptionRow label="Trashed">
                    <Switch size="sm" aria-label="Trashed" checked={isTrash} onCheckedChange={show} />
                </OptionRow>
            </OptionsPopover>
        </div>
    )
}
