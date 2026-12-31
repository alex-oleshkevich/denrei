import { OptionRow, OptionsPopover } from "@denrei/kit/components/app/options-popover"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Switch } from "@denrei/kit/components/ui/switch"
import { ListFilter } from "lucide-react"
import { memo } from "react"
import type { PagesSearch } from "./pages-search"

const AUTHOR_OPTIONS = [
    { value: "all", label: "All" },
    { value: "me", label: "Created by me" },
]

export type PageFiltersProps = {
    search: PagesSearch
    onSearchChange: (next: PagesSearch) => void
}

export const PageFilters = memo(function PageFilters({ search, onSearchChange }: PageFiltersProps) {
    return (
        <OptionsPopover label="Filters" icon={<ListFilter />}>
            <OptionRow label="Created by">
                <OptionSelect
                    label="Created by"
                    value={search.author ?? "all"}
                    options={AUTHOR_OPTIONS}
                    onChange={(value) => onSearchChange({ ...search, author: value === "me" ? "me" : undefined })}
                />
            </OptionRow>
            <OptionRow label="Trashed">
                <Switch
                    size="sm"
                    aria-label="Trashed"
                    checked={search.trashed === true}
                    onCheckedChange={(checked) => onSearchChange({ ...search, trashed: checked || undefined })}
                />
            </OptionRow>
        </OptionsPopover>
    )
})
