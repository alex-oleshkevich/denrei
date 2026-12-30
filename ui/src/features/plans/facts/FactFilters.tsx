import { OptionRow, OptionsPopover } from "@denrei/kit/components/app/options-popover"
import { OptionSelect, type SelectOption } from "@denrei/kit/components/app/settings/select"
import { ListFilter } from "lucide-react"
import { FACT_KIND } from "./fact-kinds"
import { FACT_KINDS, type FactKind } from "./facts-data"

const KIND_OPTIONS: readonly SelectOption<FactKind | "all">[] = [
    { value: "all", label: "All" },
    ...FACT_KINDS.map((kind) => ({ value: kind, label: FACT_KIND[kind].heading })),
]

export type FactFiltersProps = { kind: FactKind | undefined; onKindChange: (kind: FactKind | undefined) => void }

export function FactFilters({ kind, onKindChange }: FactFiltersProps) {
    return (
        <OptionsPopover label="Filters" icon={<ListFilter className={kind && "text-brand"} />}>
            <OptionRow label="Kind">
                <OptionSelect
                    label="Kind"
                    value={kind ?? "all"}
                    options={KIND_OPTIONS}
                    onChange={(next) => onKindChange(next === "all" ? undefined : next)}
                />
            </OptionRow>
        </OptionsPopover>
    )
}
