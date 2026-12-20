import { TriangleAlert } from "lucide-react"
import type { ReactNode } from "react"
import { Button } from "../ui/button"
import { Skeleton } from "../ui/skeleton"
import { EmptyState } from "./chrome"

const SKELETON_ROWS = 3

export type BlockStateProps = {
    error?: string
    errorTitle: string
    onRetry?: () => void
    isLoading?: boolean
    loadingLabel: string
    isEmpty?: boolean
    emptyIcon?: ReactNode
    emptyTitle?: string
    emptyDescription?: string
}

/** What a block shows instead of its content: an error with Retry, loading rows, or its empty state. */
export function BlockState({
    error,
    errorTitle,
    onRetry,
    isLoading,
    loadingLabel,
    isEmpty,
    emptyIcon,
    emptyTitle,
    emptyDescription,
}: BlockStateProps) {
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
                {Array.from({ length: SKELETON_ROWS }, (_, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: static skeleton placeholders never reorder
                    <div key={index} className="flex h-row items-center gap-3 px-4">
                        <Skeleton className="size-3 rounded-full" />
                        <Skeleton className="h-3 flex-1" />
                        <Skeleton className="h-3 w-16" />
                    </div>
                ))}
            </div>
        )
    }
    if (isEmpty && emptyIcon && emptyTitle) {
        return <EmptyState icon={emptyIcon} title={emptyTitle} description={emptyDescription} />
    }
    return null
}
