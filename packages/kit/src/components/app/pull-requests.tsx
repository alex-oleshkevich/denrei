import {
    CircleCheck,
    CircleX,
    GitMerge,
    GitPullRequestArrow,
    GitPullRequestClosed,
    GitPullRequestDraft,
    LoaderCircle,
} from "lucide-react"
import { memo, type ReactNode } from "react"
import { Button } from "../ui/button"
import { Skeleton } from "../ui/skeleton"
import { PropGroup } from "./properties"

export type PullRequestState = "draft" | "open" | "merged" | "closed"
export type PullRequestChecks = "passing" | "failing" | "running"

export type PullRequestItem = {
    id: string
    state: PullRequestState
    checks: PullRequestChecks | null
    number: number
    title: string
    href: string
    isLastKnown: boolean
}

const STATES: Record<PullRequestState, { icon: ReactNode; label: string }> = {
    draft: { icon: <GitPullRequestDraft className="text-fg-tertiary" />, label: "Draft" },
    open: { icon: <GitPullRequestArrow className="text-hue-green-solid" />, label: "Open" },
    merged: { icon: <GitMerge className="text-hue-purple-solid" />, label: "Merged" },
    closed: { icon: <GitPullRequestClosed className="text-fg-quaternary" />, label: "Closed" },
}

const CHECKS: Record<PullRequestChecks, { icon: ReactNode; label: string }> = {
    passing: { icon: <CircleCheck className="text-hue-green-solid" />, label: "Checks passing" },
    failing: { icon: <CircleX className="text-error" />, label: "Checks failing" },
    running: { icon: <LoaderCircle className="text-hue-amber-solid" />, label: "Checks running" },
}

const PullRequestRow = memo(function PullRequestRow({
    state,
    checks,
    number,
    title,
    href,
    isLastKnown,
}: PullRequestItem) {
    return (
        <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="flex min-w-0 gap-2.5 rounded-lg px-2 py-1.5 font-medium text-fg-secondary text-ui outline-none transition-colors duration-150 hover:bg-band hover:text-fg-primary hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus [&_svg]:size-3.5 [&_svg]:shrink-0"
        >
            <span className="grid h-lh w-4 shrink-0 place-items-center">{STATES[state].icon}</span>
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 gap-2">
                    <span className="truncate">{title}</span>
                    <span className="ml-auto shrink-0 text-fg-tertiary tabular-nums">#{number}</span>
                </span>
                <span className="flex flex-wrap items-center gap-x-2 text-fg-tertiary text-meta">
                    {STATES[state].label}
                    {checks && (
                        <span className="flex items-center gap-1">
                            {CHECKS[checks].icon}
                            {CHECKS[checks].label}
                        </span>
                    )}
                    {isLastKnown && <span>Last known state</span>}
                </span>
            </span>
        </a>
    )
})

export type PullRequestsGroupProps = {
    pullRequests: readonly PullRequestItem[]
    isLoading: boolean
    hasError: boolean
    onRetry: () => void
}

export const PullRequestsGroup = memo(function PullRequestsGroup({
    pullRequests,
    isLoading,
    hasError,
    onRetry,
}: PullRequestsGroupProps) {
    if (!isLoading && !hasError && pullRequests.length === 0) return null
    return (
        <PropGroup title="Pull requests">
            {hasError ? (
                <div className="flex items-center gap-2 px-2 text-meta">
                    <p role="alert" className="min-w-0 truncate text-error">
                        Could not load pull requests.
                    </p>
                    <Button variant="ghost" size="sm" onClick={onRetry}>
                        Retry
                    </Button>
                </div>
            ) : isLoading ? (
                <div role="status" aria-label="Loading pull requests" className="flex flex-col gap-1.5 px-2 py-1.5">
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-3 w-1/2" />
                </div>
            ) : (
                pullRequests.map((pullRequest) => <PullRequestRow key={pullRequest.id} {...pullRequest} />)
            )}
        </PropGroup>
    )
})
