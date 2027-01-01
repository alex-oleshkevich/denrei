import { type AgentChange, useAgentMotion, ValueSwap } from "@denrei/kit/components/app/agent-change"
import { RowTitleLink } from "@denrei/kit/components/app/list"
import { Person, type PersonData } from "@denrei/kit/components/app/people"
import { type LabelData, LabelPills, Pill } from "@denrei/kit/components/app/pills"
import { PullRequestLink, type PullRequestLinkProps } from "@denrei/kit/components/app/pull-requests"
import { cn } from "@denrei/kit/lib/utils"
import type { ComponentProps, ReactElement, ReactNode } from "react"
import { memo } from "react"
import { PropertyPill, SpendText } from "./IssueRow"
import { PriorityIcon, StatusIcon, type StatusIconData, TypeIcon } from "./issue-icons"
import { type IssueSpendData, partialSpendHint } from "./issue-spend-data"
import type { IssueType } from "./issues-data"
import type { IssueViewSearch } from "./view-search"

const CARD_LABELS = 2

export type IssueCardProps = Omit<ComponentProps<"div">, "title" | "children"> & {
    issueKey: string
    title: string
    type?: IssueType
    status: StatusIconData | undefined
    priority: number
    assignee?: PersonData
    delegate?: PersonData
    labels?: readonly LabelData[]
    release?: string
    releaseStatus?: StatusIconData
    apps?: string
    pullRequest?: PullRequestLinkProps
    spend?: IssueSpendData
    hide?: IssueViewSearch["hide"]
    updated: string
    link?: ReactElement
    menu?: ReactNode
    /** What an agent just changed. The card shows it when `changeValue` is what changed. */
    change?: AgentChange
    changeValue?: string
}

export const IssueCard = memo(function IssueCard({
    issueKey,
    title,
    type,
    status,
    priority,
    assignee,
    delegate,
    labels,
    release,
    releaseStatus,
    apps,
    pullRequest,
    spend,
    hide,
    updated,
    link,
    menu,
    change,
    changeValue,
    className,
    ...props
}: IssueCardProps) {
    const shownSpend = hide?.includes("spend") ? undefined : spend
    const motion = useAgentMotion(changeValue, change, "top-auto bottom-1")
    return (
        <div
            className={cn(
                "press-row relative flex flex-col gap-1.5 rounded-lg bg-tile px-3 py-2.5 shadow-card outline-none transition-colors duration-150 hover:bg-band hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus",
                motion.className,
                className,
            )}
            {...props}
        >
            {motion.badge}
            <div className="flex items-center">
                <span className="tabular shrink-0 whitespace-nowrap text-fg-tertiary text-meta tracking-[-0.02em]">
                    {issueKey}
                </span>
                {type === "bug" && (
                    <span className="ml-1.5 grid place-items-center">
                        <TypeIcon type="bug" />
                    </span>
                )}
                <span className="ml-auto flex items-center gap-1.5">
                    {pullRequest && !hide?.includes("pull_request") && <PullRequestLink {...pullRequest} />}
                    <ValueSwap value={`${delegate?.name}/${assignee?.name}`} change={change}>
                        <span className="flex items-center -space-x-1">
                            {delegate && <Person person={delegate} />}
                            <Person person={assignee} />
                        </span>
                    </ValueSwap>
                </span>
                {menu && <span className="-my-2 -mr-2 ml-1 relative z-[1] flex">{menu}</span>}
            </div>
            <div className="flex gap-2">
                <span className="mt-0.5 grid shrink-0 place-items-center self-start">
                    <ValueSwap value={status?.name} change={change}>
                        <StatusIcon status={status} />
                    </ValueSwap>
                </span>
                <RowTitleLink
                    link={link}
                    title={partialSpendHint(shownSpend)}
                    className="line-clamp-2 text-fg-primary text-ui max-md:text-row"
                >
                    {title}
                </RowTitleLink>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className="grid h-pill w-6 place-items-center rounded-md border border-line-secondary">
                    <ValueSwap value={priority} change={change}>
                        <PriorityIcon priority={priority} />
                    </ValueSwap>
                </span>
                {/* Mounted without labels too, so that the first one an agent adds is seen as new. */}
                {labels && !hide?.includes("labels") && (
                    <LabelPills labels={labels} max={CARD_LABELS} change={change} />
                )}
                {release && !hide?.includes("release") && (
                    <PropertyPill name="Release" value={release} status={releaseStatus} change={change} />
                )}
                {apps && !hide?.includes("app") && <PropertyPill name="Apps" value={apps} change={change} />}
                {shownSpend && (
                    <Pill>
                        <SpendText spend={shownSpend} />
                    </Pill>
                )}
            </div>
            {!hide?.includes("updated") && <span className="text-fg-secondary text-meta">Updated {updated}</span>}
        </div>
    )
})
