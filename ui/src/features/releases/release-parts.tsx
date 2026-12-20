import { useRender } from "@base-ui/react/use-render"
import { CircleAlert } from "lucide-react"
import { Fragment, memo, type ReactElement, type ReactNode } from "react"
import { StatusIcon, type StatusIconData } from "@/features/issues"

export type ReleaseStage = "planned" | "in_progress" | "released" | "canceled"

export const RELEASE_STAGE_LABEL: Record<ReleaseStage, string> = {
    planned: "Planned",
    in_progress: "In progress",
    released: "Released",
    canceled: "Canceled",
}

const stageGlyph: Record<ReleaseStage, StatusIconData> = {
    planned: { name: RELEASE_STAGE_LABEL.planned, category: "unstarted" },
    in_progress: { name: RELEASE_STAGE_LABEL.in_progress, category: "started" },
    released: { name: RELEASE_STAGE_LABEL.released, category: "completed" },
    canceled: { name: RELEASE_STAGE_LABEL.canceled, category: "canceled" },
}

export type ReleaseStageIconProps = { stage: ReleaseStage; className?: string }

export const ReleaseStageIcon = memo(function ReleaseStageIcon({ stage, className }: ReleaseStageIconProps) {
    return <StatusIcon status={stageGlyph[stage]} className={className} />
})

export type ReleaseData = {
    release_id: string
    version: string
    name: string | null
    stage: ReleaseStage
    target_date: string | null
    released_on: string | null
}

export function releaseLabel({ version, name }: Pick<ReleaseData, "version" | "name">) {
    const trimmed = name?.trim()
    return trimmed ? `${version} · ${trimmed}` : version
}

export type IssueRefData = { issue_id: string; issue_key: string; title: string; link: ReactElement }

function IssueRef({ issue }: { issue: IssueRefData }) {
    return useRender({
        render: issue.link,
        props: {
            className: "relative z-[1] rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-focus",
            children: (
                <>
                    <span className="tabular text-fg-tertiary">{issue.issue_key}</span> {issue.title}
                </>
            ),
        },
    })
}

export type IssueRefsProps = { issues: readonly IssueRefData[] }

export function IssueRefs({ issues }: IssueRefsProps) {
    return issues.map((issue, index) => (
        <Fragment key={issue.issue_id}>
            {index > 0 && ", "}
            <IssueRef issue={issue} />
        </Fragment>
    ))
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
                `sub_issue:${reason.sub_issue.issue_id}`,
                <>
                    <IssueRef issue={reason.issue} /> has an open sub-issue, <IssueRef issue={reason.sub_issue} />.
                </>,
            ]
        case "open_epic":
            return [
                `epic:${reason.epic_id}`,
                <>
                    Epic {reason.title} has open issues outside this release: <IssueRefs issues={reason.issues} />.
                </>,
            ]
    }
}

export type ReadinessReasonsProps = { reasons: readonly ReadinessReason[] }

export function ReadinessReasons({ reasons }: ReadinessReasonsProps) {
    return (
        <ul className="flex flex-col gap-1.5 text-fg-secondary text-ui">
            {reasons.map((reason) => {
                const [key, text] = reasonRow(reason)
                return (
                    <li key={key} className="flex gap-2">
                        <CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-hue-amber-solid" />
                        <span className="wrap-anywhere min-w-0">{text}</span>
                    </li>
                )
            })}
        </ul>
    )
}
