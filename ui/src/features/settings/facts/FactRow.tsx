import { ListRow } from "@denrei/kit/components/app/list"
import { Pill } from "@denrei/kit/components/app/pills"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { inputClass } from "@denrei/kit/components/app/settings/controls"
import { cn } from "@denrei/kit/lib/utils"
import { Pin } from "lucide-react"
import { memo, useState } from "react"
import { FACT_KIND_NAME } from "./fact-kinds"
import { FACT_KINDS, type FactData, type FactKind } from "./facts-data"

export type FactRowProps = {
    fact: FactData
    onEdit: (fact_id: string, text: string) => void
    onReplace: (fact: FactData, text: string) => void
    onChangeKind: (fact_id: string, kind: FactKind) => void
    onTogglePin: (fact: FactData) => void
    onDelete: (fact: FactData) => void
}

type Mode = "edit" | "replace"

const sourceLabel = (fact: FactData) => {
    const { source } = fact
    if (source?.kind === "epic") return source.title
    return source?.key
}

export const FactRow = memo(function FactRow({
    fact,
    onEdit,
    onReplace,
    onChangeKind,
    onTogglePin,
    onDelete,
}: FactRowProps) {
    const [mode, setMode] = useState<Mode>()
    const isReplaced = fact.superseded_by !== null

    const save = (text: string) => {
        const next = text.trim()
        if (next && next !== fact.text) mode === "replace" ? onReplace(fact, next) : onEdit(fact.fact_id, next)
        setMode(undefined)
    }
    const getActions = (): RowMenuAction[] => {
        const remove: RowMenuAction = {
            id: "delete",
            label: "Delete…",
            destructive: true,
            onSelect: () => onDelete(fact),
        }
        if (isReplaced) return [remove]
        return [
            { id: "edit", label: "Edit", movesFocus: true, onSelect: () => setMode("edit") },
            { id: "replace", label: "Replace", movesFocus: true, onSelect: () => setMode("replace") },
            {
                type: "submenu",
                id: "kind",
                label: "Change kind",
                items: FACT_KINDS.map((kind) => ({
                    id: kind,
                    label: FACT_KIND_NAME[kind],
                    checked: kind === fact.kind,
                    onSelect: () => onChangeKind(fact.fact_id, kind),
                })),
            },
            { id: "pin", label: fact.is_pinned ? "Unpin" : "Pin", onSelect: () => onTogglePin(fact) },
            { type: "separator", id: "separator" },
            remove,
        ]
    }

    return (
        <ListRow className={cn(isReplaced && "text-fg-tertiary")}>
            {fact.is_pinned && <Pin aria-label="Pinned" className="size-3.5 shrink-0 text-fg-tertiary" />}
            {mode ? (
                <input
                    // biome-ignore lint/a11y/noAutofocus: the person chose Edit or Replace
                    autoFocus
                    aria-label={mode === "edit" ? "Edit fact" : "Replacement fact"}
                    defaultValue={fact.text}
                    maxLength={2000}
                    onFocus={(event) => event.currentTarget.select()}
                    onBlur={(event) => save(event.currentTarget.value)}
                    onKeyDown={(event) => {
                        if (event.key === "Enter") event.currentTarget.blur()
                        if (event.key === "Escape") {
                            event.currentTarget.value = fact.text
                            setMode(undefined)
                        }
                    }}
                    className={inputClass}
                />
            ) : (
                <span title={fact.text} className={cn("min-w-0 flex-1 truncate", !isReplaced && "text-fg-primary")}>
                    {fact.text}
                </span>
            )}
            {isReplaced && <Pill>Replaced</Pill>}
            <RowColumn priority={1}>
                <span className="w-24 shrink-0 truncate text-fg-tertiary text-meta">{sourceLabel(fact)}</span>
            </RowColumn>
            <RowColumn priority={2}>
                <span className="w-24 shrink-0 truncate text-fg-tertiary text-meta">{fact.author.name}</span>
            </RowColumn>
            <RowMenu label={`Actions for ${fact.text}`} getActions={getActions} />
        </ListRow>
    )
})
