import { inputClass } from "@denrei/kit/components/app/settings/controls"
import { Button } from "@denrei/kit/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@denrei/kit/components/ui/popover"
import { Switch } from "@denrei/kit/components/ui/switch"
import { cn } from "@denrei/kit/lib/utils"
import { ListFilter } from "lucide-react"
import { memo, type ReactNode } from "react"
import { FACT_KIND_LABEL } from "./fact-kinds"
import type { FactSearch } from "./fact-search"
import { FACT_KINDS, type FactKind } from "./facts-data"

export type FactFiltersProps = {
    search: FactSearch
    onChange: (next: FactSearch) => void
}

export const FactFilters = memo(function FactFilters({ search, onChange }: FactFiltersProps) {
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
                <FilterRow label="Kind">
                    <select
                        aria-label="Kind"
                        className={cn(inputClass, "w-auto")}
                        value={search.kind ?? ""}
                        onChange={(event) =>
                            onChange({ ...search, kind: (event.target.value || undefined) as FactKind | undefined })
                        }
                    >
                        <option value="">All</option>
                        {FACT_KINDS.map((kind) => (
                            <option key={kind} value={kind}>
                                {FACT_KIND_LABEL[kind]}
                            </option>
                        ))}
                    </select>
                </FilterRow>
                <FilterRow label="Pinned only">
                    <Switch
                        size="sm"
                        aria-label="Pinned only"
                        checked={search.pinned === true}
                        onCheckedChange={(checked) => onChange({ ...search, pinned: checked || undefined })}
                    />
                </FilterRow>
                <FilterRow label="Show replaced">
                    <Switch
                        size="sm"
                        aria-label="Show replaced"
                        checked={search.replaced === true}
                        onCheckedChange={(checked) => onChange({ ...search, replaced: checked || undefined })}
                    />
                </FilterRow>
            </PopoverContent>
        </Popover>
    )
})

type FilterRowProps = { label: string; children: ReactNode }

function FilterRow({ label, children }: FilterRowProps) {
    return (
        <div className="flex h-prop items-center gap-2.5 text-fg-secondary text-ui">
            {label}
            <span className="ml-auto flex items-center">{children}</span>
        </div>
    )
}
