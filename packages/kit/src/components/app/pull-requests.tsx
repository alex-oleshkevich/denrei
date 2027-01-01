import {
    GitMerge,
    GitPullRequestArrow,
    GitPullRequestClosed,
    GitPullRequestDraft,
    type LucideIcon,
    X,
} from "lucide-react"
import { memo } from "react"
import { cn } from "../../lib/utils"
import { LoadedPropGroup } from "./properties"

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

const STATES: Record<PullRequestState, { Icon: LucideIcon; color: string; label: string }> = {
    draft: { Icon: GitPullRequestDraft, color: "text-fg-tertiary", label: "Draft" },
    open: { Icon: GitPullRequestArrow, color: "text-hue-blue-icon", label: "Open" },
    merged: { Icon: GitMerge, color: "text-hue-purple-icon", label: "Merged" },
    closed: { Icon: GitPullRequestClosed, color: "text-fg-tertiary", label: "Closed" },
}

const CHECKS: Record<PullRequestChecks, { color: string; label: string }> = {
    passing: { color: "text-hue-green-icon", label: "Checks passing" },
    failing: { color: "text-error", label: "Checks failing" },
    running: { color: "text-hue-amber-icon", label: "Checks running" },
}

export type PullRequestLinkProps = Omit<PullRequestItem, "id">

function pullRequestName({ state, checks, number, title, isLastKnown }: PullRequestLinkProps) {
    const { label } = STATES[state]
    const checksLabel = checks ? CHECKS[checks].label.toLowerCase() : state === "open" && "no checks"
    const status = checksLabel ? `${label}, ${checksLabel}` : label
    return `#${number} ${title}. ${status}${isLastKnown ? ", last known state" : ""}`
}

type PullRequestIconProps = Pick<PullRequestItem, "state" | "checks"> & { className?: string }

function PullRequestIcon({ state, checks, className }: PullRequestIconProps) {
    const { Icon, color } = STATES[state]
    const openChecks = state === "open" ? checks : null
    const isFailing = openChecks === "failing"

    return (
        <span
            className={cn(
                "relative grid size-5 shrink-0 place-items-center",
                openChecks ? CHECKS[openChecks].color : color,
                className,
            )}
        >
            <Icon
                aria-hidden
                className={cn(
                    "size-3.5",
                    isFailing && "[mask-image:radial-gradient(circle_at_80%_80%,transparent_5px,black_5px)]",
                )}
            />
            {isFailing && <X aria-hidden className="absolute right-px bottom-px size-2.5" strokeWidth={4} />}
        </span>
    )
}

export const PullRequestLink = memo(function PullRequestLink(props: PullRequestLinkProps) {
    const name = pullRequestName(props)

    return (
        <a
            href={props.href}
            target="_blank"
            rel="noreferrer"
            title={name}
            aria-label={name}
            // A draggable card around the link would take the pointer as the start of a drag.
            onPointerDown={(event) => event.stopPropagation()}
            className="press-shrink relative z-[1] flex shrink-0 items-center justify-center rounded-md outline-none max-md:size-control md:after:absolute md:after:-inset-0.5 transition-colors duration-150 hover:bg-band hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus"
        >
            <PullRequestIcon state={props.state} checks={props.checks} />
        </a>
    )
})

const PullRequestRow = memo(function PullRequestRow(props: PullRequestItem) {
    const name = pullRequestName(props)

    return (
        <a
            href={props.href}
            target="_blank"
            rel="noreferrer"
            title={name}
            aria-label={name}
            className="press-row flex min-h-item min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 font-medium text-fg-secondary text-ui outline-none transition-colors duration-150 hover:bg-band hover:text-fg-primary hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus max-md:text-row"
        >
            <PullRequestIcon state={props.state} checks={props.checks} className="-mx-0.5" />
            <span className="truncate">{props.title}</span>
            <span className="ml-auto shrink-0 text-fg-tertiary tabular-nums">#{props.number}</span>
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
    return (
        <LoadedPropGroup title="Pull requests" isLoading={isLoading} hasError={hasError} onRetry={onRetry}>
            {pullRequests.map((pullRequest) => (
                <PullRequestRow key={pullRequest.id} {...pullRequest} />
            ))}
        </LoadedPropGroup>
    )
})
