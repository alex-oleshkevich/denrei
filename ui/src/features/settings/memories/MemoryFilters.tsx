import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Button } from "@denrei/kit/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@denrei/kit/components/ui/popover"
import { Switch } from "@denrei/kit/components/ui/switch"
import { ListFilter } from "lucide-react"
import { memo, type ReactNode } from "react"
import { MEMORY_KINDS, type MemoryKind } from "./memories-data"
import { MEMORY_KIND_LABEL } from "./memory-kinds"
import type { MemorySearch } from "./memory-search"

const KIND_OPTIONS = [
    { value: "all", label: "All" },
    ...MEMORY_KINDS.map((kind) => ({ value: kind, label: MEMORY_KIND_LABEL[kind] })),
]

export type MemoryFiltersProps = {
    search: MemorySearch
    onChange: (next: MemorySearch) => void
}

export const MemoryFilters = memo(function MemoryFilters({ search, onChange }: MemoryFiltersProps) {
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
                    <OptionSelect
                        label="Kind"
                        value={search.kind ?? "all"}
                        options={KIND_OPTIONS}
                        onChange={(kind) =>
                            onChange({ ...search, kind: kind === "all" ? undefined : (kind as MemoryKind) })
                        }
                    />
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
