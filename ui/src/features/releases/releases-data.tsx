import type { Hue } from "@denrei/kit/components/app/initial-mark"
import type { PersonData } from "@denrei/kit/components/app/people"
import { memo, type ReactElement } from "react"
import { type EpicData, type IssueType, StatusIcon, type StatusIconData } from "@/features/issues"

export type ReleaseStage = "planned" | "in_progress" | "released" | "canceled"

export const RELEASE_STAGES: readonly ReleaseStage[] = ["planned", "in_progress", "released", "canceled"]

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

export function formatReleaseLabel(release: { version: string; name?: string | null }): string {
    const name = release.name?.trim()
    return name ? `${release.version} · ${name}` : release.version
}

export type ReleaseSummary = {
    release_id: string
    version: string
    name: string | null
    stage: ReleaseStage
    target_date: string | null
    released_on: string | null
    link?: ReactElement
}

export type ReleaseAppRef = { app_id: string; name: string }

export type ReleaseAppVersion = ReleaseAppRef & {
    version: string
    live_version: string | null
}

export type OpenIssueRef = {
    issue_id: string
    key: string
    title: string
}

export type ReleaseEpicItem = {
    epic_id: string
    title: string
    hue: Hue
    state: EpicData["state"]
    completed_issues: number
    counted_issues: number
    outside_open_issues: readonly OpenIssueRef[]
    link?: ReactElement
}

export type ReleaseIssueItem = {
    issue_id: string
    key: string
    title: string
    type?: IssueType
    status: StatusIconData | undefined
    priority: number
    assignee?: PersonData
    updated: string
    app_ids: readonly string[]
    link?: ReactElement
}

export type ReadinessReason =
    | { kind: "no_issues" }
    | { kind: "open_issue"; key: string; title: string }
    | { kind: "epic_not_done"; epic_id: string; title: string; outside_issues: readonly OpenIssueRef[] }
    | { kind: "open_sub_issue"; key: string; title: string; parent_key: string }

export type ReleaseReadinessData = {
    reasons: readonly ReadinessReason[]
    past_target_date?: string | null
}

export function OpenIssueList({ issues }: { issues: readonly OpenIssueRef[] }) {
    return (
        <>
            {issues.map((issue, index) => (
                <span key={issue.issue_id}>
                    {index > 0 && ", "}
                    <span className="tabular text-fg-tertiary text-meta">{issue.key}</span> {issue.title}
                </span>
            ))}
        </>
    )
}

export function ReadinessReasonList({ reasons }: { reasons: readonly ReadinessReason[] }) {
    return (
        <ul className="flex flex-col gap-1.5 text-fg-secondary text-ui">
            {reasons.map((reason) => {
                if (reason.kind === "no_issues") {
                    return <li key="no_issues">This release has no issues.</li>
                }
                if (reason.kind === "open_issue") {
                    return (
                        <li key={`open:${reason.key}`} className="wrap-anywhere">
                            <span className="tabular text-fg-tertiary text-meta">{reason.key}</span> {reason.title} is
                            not finished.
                        </li>
                    )
                }
                if (reason.kind === "open_sub_issue") {
                    return (
                        <li key={`sub:${reason.parent_key}:${reason.key}`} className="wrap-anywhere">
                            <span className="tabular text-fg-tertiary text-meta">{reason.parent_key}</span> has open
                            sub-issue <span className="tabular text-fg-tertiary text-meta">{reason.key}</span>{" "}
                            {reason.title}.
                        </li>
                    )
                }
                return (
                    <li key={`epic:${reason.epic_id}`} className="wrap-anywhere">
                        Epic {reason.title} is not done
                        {reason.outside_issues.length > 0 && (
                            <>
                                : open outside this release: <OpenIssueList issues={reason.outside_issues} />
                            </>
                        )}
                        .
                    </li>
                )
            })}
        </ul>
    )
}
