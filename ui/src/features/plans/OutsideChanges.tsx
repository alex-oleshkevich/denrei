import { CollapsibleSection } from "@denrei/kit/components/app/collapsible-section"
import { Button } from "@denrei/kit/components/ui/button"
import { usePageCommandContext } from "@/commands"
import { ago } from "@/lib/dates"
import type { PlanReply } from "./plans-data"

export type OutsideChangesProps = { changes: readonly PlanReply[]; onUndo: (change_id: string) => void }

/** What agents changed from a terminal, or in a chat before this one. */
export function OutsideChanges({ changes, onUndo }: OutsideChangesProps) {
    const newest = changes[0]
    usePageCommandContext({ planChange: newest && { undo: () => onUndo(newest.change_id) } })
    if (!newest) return null

    return (
        <div className="shrink-0 border-line-secondary border-b px-4 pb-2.5">
            <CollapsibleSection title="Changes outside this chat" storageKey="plan-outside-changes">
                <ul className="max-h-40 overflow-y-auto">
                    {changes.map(({ change_id, agent, created_at }) => {
                        const name = agent?.name ?? "An agent"
                        return (
                            <li key={change_id} className="flex min-h-control items-center gap-2 text-ui">
                                <span className="min-w-0 flex-1 truncate">{name}</span>
                                <time dateTime={created_at} className="shrink-0 text-fg-tertiary text-meta">
                                    {ago(created_at)}
                                </time>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    aria-label={`Undo the change of ${name}, ${ago(created_at)}`}
                                    className="max-md:h-touch"
                                    onClick={() => onUndo(change_id)}
                                >
                                    Undo
                                </Button>
                            </li>
                        )
                    })}
                </ul>
            </CollapsibleSection>
        </div>
    )
}
