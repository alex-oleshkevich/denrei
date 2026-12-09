import { Button } from "@denrei/kit/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@denrei/kit/components/ui/popover"
import { Switch } from "@denrei/kit/components/ui/switch"
import { ListFilter } from "lucide-react"
import { memo } from "react"
import type { PagesSearch } from "./pages-search"

export type PageFiltersProps = {
    search: PagesSearch
    onSearchChange: (next: PagesSearch) => void
}

export const PageFilters = memo(function PageFilters({ search, onSearchChange }: PageFiltersProps) {
    return (
        <Popover>
            <PopoverTrigger
                render={
                    <Button variant="ghost" size="icon" aria-label="Filters">
                        <ListFilter />
                    </Button>
                }
            />
            <PopoverContent align="end" aria-label="Filters" className="w-[300px] gap-3 p-3">
                <div className="flex h-prop items-center gap-2.5 text-fg-secondary text-ui">
                    Trashed
                    <span className="ml-auto flex items-center">
                        <Switch
                            size="sm"
                            aria-label="Trashed"
                            checked={search.trashed === true}
                            onCheckedChange={(checked) => onSearchChange({ ...search, trashed: checked || undefined })}
                        />
                    </span>
                </div>
            </PopoverContent>
        </Popover>
    )
})
