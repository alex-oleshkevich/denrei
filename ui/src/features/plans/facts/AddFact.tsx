import { AddField } from "@denrei/kit/components/app/add-field"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import type { Ref } from "react"
import { FACT_KIND_OPTIONS } from "./fact-kinds"
import { FACT_MAX_LENGTH, type FactKind } from "./facts-data"

export type AddFactProps = {
    kind: FactKind
    onKindChange: (kind: FactKind) => void
    onAdd: (text: string) => void
    ref?: Ref<HTMLInputElement>
}

export function AddFact({ kind, onKindChange, onAdd, ref }: AddFactProps) {
    return (
        <div className="flex items-center gap-2">
            <AddField
                ref={ref}
                label="Add a fact"
                maxLength={FACT_MAX_LENGTH}
                onAdd={onAdd}
                className="min-w-0 flex-1 px-2"
            />
            <OptionSelect
                label="Kind"
                value={kind}
                options={FACT_KIND_OPTIONS}
                onChange={onKindChange}
                align="end"
                className="shrink-0"
            />
        </div>
    )
}
