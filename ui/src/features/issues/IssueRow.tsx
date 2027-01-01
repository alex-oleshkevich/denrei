import { type AgentChange, START_BADGE, useAgentMotion, ValueSwap } from "@denrei/kit/components/app/agent-change"
import { ListRow, RESPONSIVE_ROW, RowTitleLink, TwoLineRow } from "@denrei/kit/components/app/list"
import { Person, type PersonData } from "@denrei/kit/components/app/people"
import { type LabelData, LabelPills, Pill } from "@denrei/kit/components/app/pills"
import { PullRequestLink, type PullRequestLinkProps } from "@denrei/kit/components/app/pull-requests"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { cn } from "@denrei/kit/lib/utils"
import { Bot } from "lucide-react"
import type { ComponentProps, ReactElement, ReactNode } from "react"
import { memo } from "react"
import { rowUsageText } from "@/features/sessions/usage-format"
import { PRIORITY_LABELS, PriorityIcon, StatusIcon, type StatusIconData, TypeIcon } from "./issue-icons"
import { type IssueSpendData, partialSpendHint } from "./issue-spend-data"
import type { IssueType } from "./issues-data"
import type { IssueViewSearch } from "./view-search"

const ROW_LABELS = 2

export type IssueProperty = "status" | "priority" | "assignee" | "delegate"

/** Wraps a property trigger (a real button that spreads props and ref) in a picker. Keep it stable so memoized rows skip re-rendering. */
export type WrapProperty = (property: IssueProperty, trigger: ReactElement) => ReactNode

const propertyName: Record<IssueProperty, string> = {
    status: "Status",
    priority: "Priority",
    assignee: "Assignee",
    delegate: "Delegate",
}

const triggerClass =
    "press-shrink relative z-[1] rounded-md transition-colors duration-150 hover:bg-band hover:duration-0 aria-expanded:bg-band"

/** The button is named by its content behind a visually hidden "Property: " prefix, so the name always contains the visible text. */
function propertyTrigger(
    wrap: WrapProperty | undefined,
    property: IssueProperty,
    label: string,
    className: string,
    children: ReactNode,
): ReactNode {
    if (!wrap) return <span className={className}>{children}</span>
    return wrap(
        property,
        <button type="button" title={label} className={cn(triggerClass, className)}>
            <span className="sr-only">{`${propertyName[property]}: `}</span>
            {children}
        </button>,
    )
}

const hoverOnly =
    "opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100 group-data-focused:opacity-100 aria-expanded:opacity-100"

type IssueKeyColumnProps = { issueKey: string; className?: string }

export function IssueKeyColumn({ issueKey, className }: IssueKeyColumnProps) {
    return (
        <RowColumn priority={1} className={className}>
            <span className="tabular min-w-[9ch] shrink-0 whitespace-nowrap text-fg-tertiary text-meta tracking-[-0.02em]">
                {issueKey}
            </span>
        </RowColumn>
    )
}

export type PropertyPillProps = {
    name: "Release" | "Apps"
    value: string
    status?: StatusIconData
    change?: AgentChange
}

export function PropertyPill({ name, value, status, change }: PropertyPillProps) {
    return (
        <Pill
            title={`${name}: ${value}${status ? ` (${status.name})` : ""}`}
            icon={status && <StatusIcon status={status} />}
            className="min-w-0 max-w-40"
        >
            <span className="sr-only">{`${name}: `}</span>
            <span className="truncate">
                <ValueSwap value={value} change={change} truncates>
                    {value}
                </ValueSwap>
            </span>
        </Pill>
    )
}

export type SpendTextProps = { spend: IssueSpendData; className?: string }

export function SpendText({ spend, className }: SpendTextProps) {
    const hint = partialSpendHint(spend)
    return (
        <span className={cn("tabular shrink-0 whitespace-nowrap", className)}>
            <span className="sr-only">Spend: </span>
            {rowUsageText(spend)}
            {hint && (
                <>
                    +<span className="sr-only">. {hint}</span>
                </>
            )}
        </span>
    )
}

export type IssueRowProps = Omit<ComponentProps<typeof ListRow>, "title" | "children" | "render"> & {
    /** Issue identifier, e.g. "MOB-142" (`key` is reserved by React). */
    issueKey: string
    title: string
    type?: IssueType
    status: StatusIconData | undefined
    priority: number
    assignee?: PersonData
    delegate?: PersonData
    canDelegate?: boolean
    labels?: readonly LabelData[]
    release?: string
    releaseStatus?: StatusIconData
    apps?: string
    /** `null` keeps the column of a row without one; leave it out for no column. */
    pullRequest?: PullRequestLinkProps | null
    spend?: IssueSpendData
    hide?: IssueViewSearch["hide"]
    /** Relative time, e.g. "2h". */
    updated: string
    link?: ReactElement
    isMobile?: boolean
    wrapProperty?: WrapProperty
    actions?: ReactNode
    /** What an agent just changed. The row shows it when `changeValue` is what changed. */
    change?: AgentChange
    changeValue?: string
}

/**
 * Below `@md/panel`, where the key and value columns are hidden, the row grows to two lines: the title, then the key and
 * the assignee (virtualized lists must measure rows rather than assume `h-row`). Issue lists use `TwoLineRow` on phones.
 */
export const IssueRow = memo(function IssueRow({
    issueKey,
    title,
    type,
    status,
    priority,
    assignee,
    delegate,
    canDelegate,
    labels,
    release,
    releaseStatus,
    apps,
    pullRequest,
    spend,
    hide,
    updated,
    link,
    isMobile,
    wrapProperty,
    actions,
    change,
    changeValue,
    className,
    ...props
}: IssueRowProps) {
    const motion = useAgentMotion(changeValue, change, START_BADGE)
    const shownLabels = hide?.includes("labels") ? undefined : labels
    const showsUpdated = !hide?.includes("updated")
    const releasePill = release && !hide?.includes("release") && (
        <PropertyPill name="Release" value={release} status={releaseStatus} change={change} />
    )
    const appsPill = apps && !hide?.includes("app") && <PropertyPill name="Apps" value={apps} change={change} />
    const shownSpend = hide?.includes("spend") ? undefined : spend
    const hasPullRequestSlot = pullRequest !== undefined && !hide?.includes("pull_request")
    const pullRequestSlot =
        hasPullRequestSlot &&
        (pullRequest ? (
            <PullRequestLink {...pullRequest} />
        ) : (
            !isMobile && <span className="size-5 shrink-0 max-md:size-control" />
        ))
    const bugMark = type === "bug" && <TypeIcon type="bug" />
    const peopleNames = `${delegate?.name}/${assignee?.name}`
    const peopleMarks = (
        <>
            {delegate && <Person person={delegate} />}
            {(assignee || !isMobile) && <Person person={assignee} />}
        </>
    )

    if (isMobile) {
        return (
            <TwoLineRow
                {...props}
                className={cn(
                    "items-start border-b-0 before:pointer-events-none before:absolute before:right-4 before:bottom-0 before:left-11 before:border-line-secondary/60 before:border-b",
                    motion.className,
                    className,
                )}
                render={link}
                icon={
                    <>
                        {motion.badge}
                        <ValueSwap value={status?.name} change={change}>
                            <StatusIcon status={status} className="mt-1 size-4" />
                        </ValueSwap>
                    </>
                }
                title={
                    <span className="wrap-anywhere text-fg-primary">
                        {bugMark && <span className="mr-1 inline-flex align-middle">{bugMark}</span>}
                        {title}
                    </span>
                }
                meta={
                    <>
                        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="flex min-w-0 flex-auto items-center gap-1.5">
                                <span className="shrink-0">
                                    <ValueSwap value={priority} change={change}>
                                        <PriorityIcon priority={priority} />
                                    </ValueSwap>
                                </span>
                                <span className="tabular shrink-0">{issueKey}</span>
                                {showsUpdated && (
                                    <span className="tabular shrink-0">
                                        <span className="sr-only">Updated </span>
                                        {updated}
                                    </span>
                                )}
                                {(delegate || assignee) && (
                                    <span className="ml-auto shrink-0">
                                        <ValueSwap value={peopleNames} change={change}>
                                            <span className="flex items-center -space-x-1">{peopleMarks}</span>
                                        </ValueSwap>
                                    </span>
                                )}
                            </span>
                            {shownLabels && (
                                <LabelPills
                                    labels={shownLabels}
                                    max={ROW_LABELS}
                                    change={change}
                                    className="max-w-full shrink-0"
                                />
                            )}
                            {releasePill}
                            {appsPill}
                            {(shownSpend || pullRequestSlot) && (
                                <span className="flex shrink-0 items-center gap-1.5">
                                    {shownSpend && <SpendText spend={shownSpend} className="text-fg-secondary" />}
                                    {pullRequestSlot && <span className="p-1">{pullRequestSlot}</span>}
                                </span>
                            )}
                        </span>
                        {actions && <span className="absolute top-1/2 right-4 z-[1] -translate-y-1/2">{actions}</span>}
                    </>
                }
            />
        )
    }

    const priorityLabel = PRIORITY_LABELS[priority] ?? PRIORITY_LABELS[0]
    const wrapDelegate = canDelegate ? wrapProperty : undefined
    return (
        <ListRow {...props} className={cn(RESPONSIVE_ROW, motion.className, className)}>
            {motion.badge}
            {propertyTrigger(
                wrapProperty,
                "priority",
                `Priority: ${priorityLabel}`,
                "-m-1 grid shrink-0 place-items-center p-1 max-md:hidden",
                <ValueSwap value={priority} change={change}>
                    <PriorityIcon priority={priority} />
                </ValueSwap>,
            )}
            <IssueKeyColumn issueKey={issueKey} className="max-md:hidden" />
            {propertyTrigger(
                wrapProperty,
                "status",
                `Status: ${status?.name ?? "None"}`,
                "-m-1 grid shrink-0 place-items-center p-1 max-md:hidden",
                <ValueSwap value={status?.name} change={change}>
                    <StatusIcon status={status} />
                </ValueSwap>,
            )}
            <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex min-w-0 items-center gap-2">
                    <RowTitleLink
                        link={link}
                        title={partialSpendHint(shownSpend)}
                        className="truncate font-medium text-fg-primary text-row max-md:line-clamp-2 max-md:whitespace-normal"
                    >
                        {title}
                    </RowTitleLink>
                    {bugMark}
                </span>
                <span className="@max-md/panel:flex hidden min-w-0 items-center gap-2 text-fg-tertiary text-meta max-md:flex">
                    <span className="flex shrink-0 items-center gap-2 md:hidden">
                        <span className="sr-only">{`Priority: ${priorityLabel}, status: ${status?.name ?? "None"}`}</span>
                        <ValueSwap value={priority} change={change}>
                            <PriorityIcon priority={priority} />
                        </ValueSwap>
                        <ValueSwap value={status?.name} change={change}>
                            <StatusIcon status={status} />
                        </ValueSwap>
                    </span>
                    <span className="tabular whitespace-nowrap tracking-[-0.02em]">{issueKey}</span>
                    <span className="ml-auto flex shrink-0 items-center gap-1.5">
                        {shownSpend && <SpendText spend={shownSpend} className="text-fg-secondary" />}
                        {pullRequestSlot}
                        <ValueSwap value={peopleNames} change={change}>
                            <span
                                className={cn(
                                    "flex items-center justify-end -space-x-1",
                                    hasPullRequestSlot && "min-w-8",
                                )}
                            >
                                {peopleMarks}
                            </span>
                        </ValueSwap>
                    </span>
                </span>
            </span>
            <span className="ml-auto flex shrink-0 items-center gap-3 max-md:hidden">
                {/* Mounted without labels too, so that the first one an agent adds is seen as new. */}
                {shownLabels && (
                    <RowColumn priority={4}>
                        <LabelPills labels={shownLabels} max={ROW_LABELS} change={change} />
                    </RowColumn>
                )}
                {releasePill && <RowColumn priority={4}>{releasePill}</RowColumn>}
                {appsPill && <RowColumn priority={4}>{appsPill}</RowColumn>}
                {shownSpend && (
                    <RowColumn priority={3}>
                        <Pill>
                            <SpendText spend={shownSpend} />
                        </Pill>
                    </RowColumn>
                )}
                {pullRequestSlot && <RowColumn priority={1}>{pullRequestSlot}</RowColumn>}
                <RowColumn priority={3}>
                    <span className="-my-0.5 -mr-0.5 ml-1 flex items-center">
                        {(delegate || wrapDelegate) &&
                            propertyTrigger(
                                wrapDelegate,
                                "delegate",
                                `Delegate: ${delegate?.name ?? "None"}`,
                                cn("flex p-0.5", !delegate && hoverOnly),
                                <ValueSwap value={delegate?.name} change={change}>
                                    {delegate ? (
                                        <Person person={delegate} />
                                    ) : (
                                        <Bot role="img" aria-label="None" className="size-[18px] text-fg-tertiary" />
                                    )}
                                </ValueSwap>,
                            )}
                        {propertyTrigger(
                            wrapProperty,
                            "assignee",
                            `Assignee: ${assignee?.name ?? "Unassigned"}`,
                            "flex rounded-full p-0.5",
                            <ValueSwap value={assignee?.name} change={change}>
                                <Person person={assignee} />
                            </ValueSwap>,
                        )}
                    </span>
                </RowColumn>
                {showsUpdated && (
                    <RowColumn priority={2}>
                        <span className="tabular w-[6ch] shrink-0 whitespace-nowrap text-right text-fg-secondary text-meta">
                            {updated}
                        </span>
                    </RowColumn>
                )}
            </span>
            {actions && <span className="relative z-[1] shrink-0">{actions}</span>}
        </ListRow>
    )
})
