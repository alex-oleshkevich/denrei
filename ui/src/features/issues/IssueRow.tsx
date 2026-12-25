import { useRender } from "@base-ui/react/use-render"
import { ListRow } from "@denrei/kit/components/app/list"
import { Person, type PersonData } from "@denrei/kit/components/app/people"
import { type LabelData, LabelPills, Pill } from "@denrei/kit/components/app/pills"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { cn } from "@denrei/kit/lib/utils"
import { Bot } from "lucide-react"
import type { ComponentProps, ReactElement, ReactNode } from "react"
import { memo } from "react"
import { PRIORITY_LABELS, PriorityIcon, StatusIcon, type StatusIconData, TypeIcon } from "./issue-icons"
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
    "relative z-[1] rounded-md transition-colors duration-150 hover:bg-band hover:duration-0 aria-expanded:bg-band"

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

type IssueKeyColumnProps = { issueKey: string }

export function IssueKeyColumn({ issueKey }: IssueKeyColumnProps) {
    return (
        <RowColumn priority={1}>
            <span className="tabular min-w-[9ch] shrink-0 whitespace-nowrap text-fg-tertiary text-meta tracking-[-0.02em]">
                {issueKey}
            </span>
        </RowColumn>
    )
}

const stretchedLink =
    "min-w-0 font-medium text-fg-secondary after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-focus focus-visible:after:-outline-offset-2"

type RowTitleLinkProps = { link?: ReactElement; title?: string; className?: string; children: ReactNode }

export function RowTitleLink({ link, title, className, children }: RowTitleLinkProps) {
    return useRender({
        defaultTagName: link ? "a" : "span",
        render: link,
        props: { title, className: cn(stretchedLink, className), children },
    })
}

export type PropertyPillProps = { name: "Release" | "Apps"; value: string; status?: StatusIconData }

export function PropertyPill({ name, value, status }: PropertyPillProps) {
    return (
        <Pill
            title={`${name}: ${value}${status ? ` (${status.name})` : ""}`}
            icon={status && <StatusIcon status={status} />}
            className="min-w-0 max-w-40"
        >
            <span className="sr-only">{`${name}: `}</span>
            <span className="truncate">{value}</span>
        </Pill>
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
    hide?: IssueViewSearch["hide"]
    /** Relative time, e.g. "2h". */
    updated: string
    link?: ReactElement
    wrapProperty?: WrapProperty
    actions?: ReactNode
}

/**
 * Below `@md/panel`, where the key and value columns are hidden, the row grows to two lines: the title, then the key and
 * the assignee (virtualized lists must measure rows rather than assume `h-row`).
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
    hide,
    updated,
    link,
    wrapProperty,
    actions,
    className,
    ...props
}: IssueRowProps) {
    const assigneeMark = (
        <>
            {delegate && <Person person={delegate} />}
            <Person person={assignee} />
        </>
    )
    const wrapDelegate = canDelegate ? wrapProperty : undefined
    return (
        <ListRow {...props} className={cn("@max-md/panel:h-[calc(var(--spacing-row)*1.6)]", className)}>
            {propertyTrigger(
                wrapProperty,
                "priority",
                `Priority: ${PRIORITY_LABELS[priority] ?? PRIORITY_LABELS[0]}`,
                "-m-1 grid shrink-0 place-items-center p-1",
                <PriorityIcon priority={priority} />,
            )}
            <IssueKeyColumn issueKey={issueKey} />
            {propertyTrigger(
                wrapProperty,
                "status",
                `Status: ${status?.name ?? "None"}`,
                "-m-1 grid shrink-0 place-items-center p-1",
                <StatusIcon status={status} />,
            )}
            <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex min-w-0 items-center gap-2">
                    <RowTitleLink link={link} className="truncate font-medium text-fg-primary text-row">
                        {title}
                    </RowTitleLink>
                    {type === "bug" && <TypeIcon type="bug" />}
                </span>
                <span className="@max-md/panel:flex hidden min-w-0 items-center gap-2 text-fg-tertiary text-meta">
                    <span className="tabular whitespace-nowrap tracking-[-0.02em]">{issueKey}</span>
                    <span className="ml-auto flex shrink-0 items-center -space-x-1">{assigneeMark}</span>
                </span>
            </span>
            <span className="ml-auto flex shrink-0 items-center gap-3">
                {labels && labels.length > 0 && !hide?.includes("labels") && (
                    <RowColumn priority={4}>
                        <LabelPills labels={labels} max={ROW_LABELS} />
                    </RowColumn>
                )}
                {release && !hide?.includes("release") && (
                    <RowColumn priority={4}>
                        <PropertyPill name="Release" value={release} status={releaseStatus} />
                    </RowColumn>
                )}
                {apps && !hide?.includes("app") && (
                    <RowColumn priority={4}>
                        <PropertyPill name="Apps" value={apps} />
                    </RowColumn>
                )}
                <RowColumn priority={3}>
                    <span className="-my-0.5 -mr-0.5 ml-1 flex items-center">
                        {(delegate || wrapDelegate) &&
                            propertyTrigger(
                                wrapDelegate,
                                "delegate",
                                `Delegate: ${delegate?.name ?? "None"}`,
                                cn("flex p-0.5", !delegate && hoverOnly),
                                delegate ? (
                                    <Person person={delegate} />
                                ) : (
                                    <Bot role="img" aria-label="None" className="size-[18px] text-fg-tertiary" />
                                ),
                            )}
                        {propertyTrigger(
                            wrapProperty,
                            "assignee",
                            `Assignee: ${assignee?.name ?? "Unassigned"}`,
                            "flex rounded-full p-0.5",
                            <Person person={assignee} />,
                        )}
                    </span>
                </RowColumn>
                {!hide?.includes("updated") && (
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
