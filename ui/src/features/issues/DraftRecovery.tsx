import { Button } from "@denrei/kit/components/ui/button"
import type { useTextDraft } from "@/lib/use-text-draft"

type DraftRecoveryProps = {
    field: string
    recovery: ReturnType<typeof useTextDraft>["recovery"]
}

export function DraftRecovery({ field, recovery }: DraftRecoveryProps) {
    if (!recovery) return null
    return (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-meta">
            {recovery.conflict ? (
                <details className="w-full">
                    <summary className="cursor-pointer">The saved {field} changed. View the saved text</summary>
                    <p className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap wrap-anywhere">
                        {recovery.saved || "Empty"}
                    </p>
                </details>
            ) : (
                <p role="alert" className="text-error">
                    Could not save the {field}.
                </p>
            )}
            <Button size="sm" variant="outline" onClick={recovery.retry} disabled={recovery.checking}>
                {recovery.checking ? "Checking…" : recovery.conflict ? "Replace saved text" : "Retry"}
            </Button>
            <Button size="sm" variant="ghost" onClick={recovery.discard}>
                Discard my draft
            </Button>
        </div>
    )
}
