import { TriangleAlert } from "lucide-react"
import type { ReactNode } from "react"
import { Button } from "../ui/button"
import { Skeleton } from "../ui/skeleton"
import { EmptyState } from "./chrome"

const SKELETON_ROWS = 3
const SKELETON_KEYS = Array.from({ length: SKELETON_ROWS }, (_, row) => `skeleton-${row}`)

export type BlockStateProps = {
    isLoading?: boolean
    loadingLabel: string
    error?: string
    errorTitle: string
    onRetry?: () => void
    /** Shown in place of the children when set. */
    empty?: ReactNode
    children?: ReactNode
}

export function BlockState({ isLoading, loadingLabel, error, errorTitle, onRetry, empty, children }: BlockStateProps) {
    if (error) {
        return (
            <div role="alert" className="flex flex-1">
                <EmptyState
                    icon={<TriangleAlert />}
                    title={errorTitle}
                    description={error}
                    action={onRetry && <Button onClick={onRetry}>Retry</Button>}
                />
            </div>
        )
    }
    if (isLoading) {
        return (
            <div role="status" aria-label={loadingLabel} className="flex flex-col">
                {SKELETON_KEYS.map((key) => (
                    <div key={key} className="flex h-row items-center gap-3 px-4">
                        <Skeleton className="size-3 rounded-full" />
                        <Skeleton className="h-3 flex-1" />
                        <Skeleton className="h-3 w-16" />
                    </div>
                ))}
            </div>
        )
    }
    return empty || children
}
