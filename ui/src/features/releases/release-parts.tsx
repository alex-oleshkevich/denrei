import { useRender } from "@base-ui/react/use-render"
import { ShowMoreItems } from "@denrei/kit/components/app/show-more"
import { CircleAlert, TriangleAlert } from "lucide-react"
import type { ReactElement, ReactNode } from "react"
import type { StatusIconData } from "@/features/issues"
import type { StatusPickerStatus } from "@/features/issues/StatusPicker"

const MAX_SHOWN_ISSUES = 3

export type ReleaseStage = "planning" | "stabilizing" | "released" | "canceled"

export const RELEASE_STAGE: Record<ReleaseStage, StatusIconData & { group: string }> = {
    planning: { name: "Planning", category: "unstarted", group: "Planning" },
    stabilizing: { name: "Stabilizing", category: "started", group: "Stabilizing" },
    released: { name: "Released", category: "completed", group: "Done" },
    canceled: { name: "Canceled", category: "canceled", group: "Done" },
}

export type ReleaseStatusData = StatusPickerStatus & { stage: ReleaseStage; sort_order: number }

export type ReleaseData = {
    release_id: string
    version: string
    name: string | null
    stage: ReleaseStage
    status: ReleaseStatusData
    target_date: string | null
    released_on: string | null
}

export const isOpenRelease = ({ stage }: Pick<ReleaseData, "stage">) => stage === "planning" || stage === "stabilizing"

const LIST_ORDER: readonly ReleaseStage[] = ["stabilizing", "planning", "released", "canceled"]

export const byStatusOrder = (a: Pick<ReleaseData, "status">, b: Pick<ReleaseData, "status">) =>
    LIST_ORDER.indexOf(a.status.stage) - LIST_ORDER.indexOf(b.status.stage) || a.status.sort_order - b.status.sort_order

export function releaseLabel({ version, name }: Pick<ReleaseData, "version" | "name">) {
    const trimmed = name?.trim()
    return trimmed ? `${version} · ${trimmed}` : version
}

// The status goes before the name, so that truncation cuts the name.
export const releaseStatusLabel = ({ version, name, status }: Pick<ReleaseData, "version" | "name" | "status">) =>
    releaseLabel({ version: `${version} · ${status.name}`, name })

/** The day a release shipped once it is released, otherwise the day it aims for. */
export function releaseDate({ stage, target_date, released_on }: ReleaseData) {
    if (stage === "released" && released_on) return { label: "Released", day: released_on }
    return target_date ? { label: "Target", day: target_date } : null
}

export type IssueRefData = {
    issue_id: string
    issue_key: string
    title: string
    release?: string | null
    link: ReactElement
}

type IssueRefProps = { issue: IssueRefData }

export function IssueRef({ issue }: IssueRefProps) {
    const link = useRender({
        render: issue.link,
        props: {
            className:
                "relative z-[1] rounded-sm py-1 underline underline-offset-2 hover:text-fg-primary focus-visible:outline-2 focus-visible:outline-focus",
            children: (
                <>
                    <span className="tabular text-fg-tertiary">{issue.issue_key}</span> {issue.title}
                </>
            ),
        },
    })
    if (!issue.release) return link
    return (
        <span>
            {link} <span className="text-fg-tertiary">in {issue.release}</span>
        </span>
    )
}

export type IssueRefsProps = { issues: readonly IssueRefData[] }

export function IssueRefs({ issues }: IssueRefsProps) {
    return (
        <ul>
            {issues.map((issue) => (
                <li key={issue.issue_id} className="flex max-md:min-h-touch max-md:[&_a]:py-3">
                    <IssueRef issue={issue} />
                </li>
            ))}
        </ul>
    )
}

export type ReleaseWarningProps = { title: string; children: ReactNode }

export function ReleaseWarning({ title, children }: ReleaseWarningProps) {
    return (
        <div className="flex flex-col gap-2 rounded-lg bg-band p-3">
            <p className="flex items-center gap-2 font-medium text-fg-primary text-ui">
                <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-hue-amber-solid" />
                {title}
            </p>
            {children}
        </div>
    )
}

export type UnfinishedIssuesProps = { issues: readonly IssueRefData[] }

export function UnfinishedIssues({ issues }: UnfinishedIssuesProps) {
    return (
        <div className="mb-1 flex flex-col">
            <ShowMoreItems items={issues} limit={MAX_SHOWN_ISSUES}>
                {(shown) => (
                    <div className="wrap-anywhere max-h-36 overflow-y-auto text-fg-secondary text-ui max-md:max-h-none">
                        <IssueRefs issues={shown} />
                    </div>
                )}
            </ShowMoreItems>
        </div>
    )
}

export type ReadinessReason =
    | { kind: "no_issues" }
    | { kind: "open_issue"; issue: IssueRefData }
    | { kind: "open_sub_issue"; issue: IssueRefData; sub_issue: IssueRefData }
    | { kind: "open_epic"; epic_id: string; title: string; issues: readonly IssueRefData[] }

function reasonRow(reason: ReadinessReason): [key: string, text: ReactNode] {
    switch (reason.kind) {
        case "no_issues":
            return ["no_issues", "It has no issues."]
        case "open_issue":
            return [
                `issue:${reason.issue.issue_id}`,
                <>
                    <IssueRef issue={reason.issue} /> is not finished.
                </>,
            ]
        case "open_sub_issue":
            return [
                `sub_issue:${reason.issue.issue_id}:${reason.sub_issue.issue_id}`,
                <>
                    <IssueRef issue={reason.issue} /> has an open sub-issue, <IssueRef issue={reason.sub_issue} />.
                </>,
            ]
        case "open_epic":
            return [
                `epic:${reason.epic_id}`,
                <>
                    Epic {reason.title} has open issues outside this release:
                    <IssueRefs issues={reason.issues} />
                </>,
            ]
    }
}

export type ReadinessReasonsProps = {
    reasons: readonly ReadinessReason[]
    /** Without the warning icon on each line, for a box that already has one. */
    plain?: boolean
}

export function ReadinessReasons({ reasons, plain }: ReadinessReasonsProps) {
    return (
        <ul className="flex flex-col gap-1.5 text-fg-secondary text-ui">
            {reasons.map((reason) => {
                const [key, text] = reasonRow(reason)
                return (
                    <li key={key} className="flex gap-2">
                        {!plain && (
                            <CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-hue-amber-solid" />
                        )}
                        <div className="wrap-anywhere min-w-0">{text}</div>
                    </li>
                )
            })}
        </ul>
    )
}
