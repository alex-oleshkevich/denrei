import { BlockState } from "@denrei/kit/components/app/block-state"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { useCallback, useDeferredValue, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { PlanPaneProps } from "../plan-pane"
import { AddFact } from "./AddFact"
import { FactFilters } from "./FactFilters"
import { FactList } from "./FactList"
import { type FactKind, usePlanFacts } from "./facts-data"

export default function FactsPane({ workspace, plan, toolbar, onSelect, onAsk, onShowMessage }: PlanPaneProps) {
    const { facts, isLoading, error, retry, add, change, remove } = usePlanFacts(workspace, plan.plan_id)
    const isMobile = useIsMobile()
    const addField = useRef<HTMLInputElement>(null)
    const [query, setQuery] = useState("")
    const [kind, setKind] = useState<FactKind>()
    const [newKind, setNewKind] = useState<FactKind>("decision")
    const deferredQuery = useDeferredValue(query.trim().toLowerCase())
    const shown = useMemo(
        () => facts?.filter((fact) => (!kind || fact.kind === kind) && fact.text.toLowerCase().includes(deferredQuery)),
        [facts, kind, deferredQuery],
    )

    const focusAdd = useCallback(() => addField.current?.focus(), [])
    const clearFilters = useCallback(() => {
        setQuery("")
        setKind(undefined)
    }, [])
    const filterByKind = (next: FactKind | undefined) => {
        setKind(next)
        if (next) setNewKind(next)
    }

    const addFact = async (text: string) => {
        // The new fact must not hide behind the search or the filter.
        setQuery("")
        if (kind !== newKind) setKind(undefined)
        const isAdded = await add({ plan_item_id: crypto.randomUUID(), kind: newKind, text })
        if (!isAdded && addField.current?.value === "") addField.current.value = text
    }

    if (!shown)
        return (
            <BlockState
                isLoading={isLoading}
                loadingLabel="Loading facts"
                error={error}
                errorTitle="Could not load the facts"
                onRetry={retry}
            />
        )

    const filters = <FactFilters kind={kind} onKindChange={filterByKind} />

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex shrink-0 flex-col gap-2 px-4 pt-3 pb-2">
                <div className="flex items-center gap-2">
                    <SearchField
                        label="Search facts"
                        placeholder="Search facts"
                        value={query}
                        onValueChange={setQuery}
                        className="md:max-w-xs"
                    />
                    {isMobile ? toolbar && createPortal(filters, toolbar) : filters}
                </div>
                <AddFact ref={addField} kind={newKind} onKindChange={setNewKind} onAdd={addFact} />
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-auto pb-6">
                <FactList
                    facts={shown}
                    isFiltered={kind !== undefined || deferredQuery !== ""}
                    onClearFilters={clearFilters}
                    onFocusAdd={focusAdd}
                    onChange={change}
                    onRemove={remove}
                    onSelect={onSelect}
                    onAsk={onAsk}
                    onShowMessage={onShowMessage}
                />
            </div>
        </div>
    )
}
