import { Button } from "@denrei/kit/components/ui/button"

export type SectionStatusProps = {
    label: string
    isLoading: boolean
    hasError: boolean
    onRetry?: () => void
    verb?: string
}

export function SectionStatus({ label, isLoading, hasError, onRetry, verb = "Loading" }: SectionStatusProps) {
    if (hasError)
        return (
            <div className="mt-3 flex items-center gap-2 text-meta">
                <p role="alert" className="min-w-0 truncate text-error">
                    Could not load {label}.
                </p>
                {onRetry && (
                    <Button variant="ghost" size="sm" onClick={onRetry}>
                        Retry
                    </Button>
                )}
            </div>
        )
    if (isLoading)
        return (
            <p role="status" className="mt-3 text-fg-tertiary text-meta">
                {verb} {label}…
            </p>
        )
    return null
}
