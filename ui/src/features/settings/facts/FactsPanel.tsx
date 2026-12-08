import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { GroupBand, List } from "@denrei/kit/components/app/list"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { Lightbulb, Plus } from "lucide-react"
import { useDeferredValue, useMemo, useState } from "react"
import { AddFactLine } from "./AddFactLine"
import { FactFilters } from "./FactFilters"
import { FactRow } from "./FactRow"
import { FACT_KIND_ICON, FACT_KIND_LABEL } from "./fact-kinds"
import type { FactSearch } from "./fact-search"
import { FACT_KINDS, type FactChange, type FactData, type FactInput, type FactKind } from "./facts-data"

const notifyFailure = (error: unknown) =>
    toast.add({ title: error instanceof Error ? error.message : "Something went wrong", type: "error" })

const report = (action: Promise<unknown>) => void action.catch(notifyFailure)

export type FactsPanelProps = {
    facts: readonly FactData[]
    search: FactSearch
    onSearchChange: (next: FactSearch) => void
    onCreate: (input: FactInput) => Promise<unknown>
    onUpdate: (fact_id: string, change: FactChange) => Promise<unknown>
    onDelete: (fact_id: string) => Promise<unknown>
}

export function FactsPanel({ facts, search, onSearchChange, onCreate, onUpdate, onDelete }: FactsPanelProps) {
    const [query, setQuery] = useState("")
    const [isAdding, setAdding] = useState(false)
    const [deleting, setDeleting] = useState<FactData>()
    const deferredQuery = useDeferredValue(query.trim().toLowerCase())

    const groups = useMemo(() => {
        const shown = facts.filter(
            (fact) =>
                (!search.kind || fact.kind === search.kind) &&
                (!search.pinned || fact.is_pinned) &&
                (search.replaced || fact.superseded_by === null) &&
                (!deferredQuery || fact.text.toLowerCase().includes(deferredQuery)),
        )
        return FACT_KINDS.map((groupKind) => ({
            kind: groupKind,
            facts: shown.filter((f) => f.kind === groupKind),
        })).filter((group) => group.facts.length > 0)
    }, [facts, search, deferredQuery])

    const clearFilters = () => {
        setQuery("")
        onSearchChange({})
    }

    const addFact = (input: FactInput) =>
        onCreate(input).then(
            () => true,
            (error) => {
                notifyFailure(error)
                return false
            },
        )

    const actions = useMemo(
        () => ({
            onEdit: (fact_id: string, text: string) => report(onUpdate(fact_id, { text })),
            onReplace: (fact: FactData, text: string) =>
                report(onCreate({ kind: fact.kind, text, supersedes_fact_id: fact.fact_id })),
            onChangeKind: (fact_id: string, next: FactKind) => report(onUpdate(fact_id, { kind: next })),
            onTogglePin: (fact: FactData) => report(onUpdate(fact.fact_id, { is_pinned: !fact.is_pinned })),
            onDelete: setDeleting,
        }),
        [onCreate, onUpdate],
    )

    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
                <SearchField
                    label="Search facts"
                    placeholder="Search facts"
                    value={query}
                    onValueChange={setQuery}
                    className="max-w-xs"
                />
                <FactFilters search={search} onChange={onSearchChange} />
                {!isAdding && (
                    <Button variant="ghost" className="ml-auto shrink-0" onClick={() => setAdding(true)}>
                        <Plus />
                        Add fact
                    </Button>
                )}
            </div>
            {isAdding && (
                <AddFactLine kind={search.kind ?? "decision"} onAdd={addFact} onClose={() => setAdding(false)} />
            )}
            {facts.length === 0 ? (
                <EmptyState
                    icon={<Lightbulb />}
                    title="No facts yet"
                    description="Agents and people add decisions here."
                />
            ) : groups.length === 0 ? (
                <EmptyState
                    icon={<Lightbulb />}
                    title="No matching facts"
                    description="Try another word or clear the filters."
                    action={
                        <Button variant="outline" onClick={clearFilters}>
                            Clear filters
                        </Button>
                    }
                />
            ) : (
                <List aria-label="Facts" className="-mx-4">
                    {groups.map((group) => (
                        <section key={group.kind} aria-label={FACT_KIND_LABEL[group.kind]}>
                            <GroupBand
                                icon={
                                    <span className="text-fg-tertiary [&_svg]:size-3.5">
                                        {FACT_KIND_ICON[group.kind]}
                                    </span>
                                }
                                label={FACT_KIND_LABEL[group.kind]}
                            />
                            {group.facts.map((fact) => (
                                <FactRow key={fact.fact_id} fact={fact} {...actions} />
                            ))}
                        </section>
                    ))}
                </List>
            )}
            <ConfirmDialog
                open={deleting !== undefined}
                onOpenChange={(open) => !open && setDeleting(undefined)}
                title="Delete this fact?"
                description="It is removed for everyone, agents included. To keep the history, replace it instead."
                confirmLabel="Delete"
                onConfirm={() => deleting && report(onDelete(deleting.fact_id))}
            />
        </div>
    )
}
