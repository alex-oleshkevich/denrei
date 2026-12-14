import { cn } from "@denrei/kit/lib/utils"
import { Bug, CircleCheck } from "lucide-react"
import { memo } from "react"
import type { IssueType, StatusCategory } from "./issues-data"

export type StatusIconData = { name: string; category: StatusCategory; startedFill?: number }

const statusColor: Record<StatusCategory, string> = {
    backlog: "text-status-backlog",
    unstarted: "text-status-unstarted",
    started: "text-status-started",
    completed: "text-status-completed",
    canceled: "text-status-canceled",
    duplicate: "text-status-canceled",
}

const STATUS_R = 5.5
const STATUS_FILL_R = 1.5
const STATUS_FILL_CIRCUMFERENCE = 2 * Math.PI * STATUS_FILL_R
const HALF_FILL = 0.5

export type StatusIconProps = {
    status: StatusIconData | undefined
    className?: string
}

export const StatusIcon = memo(function StatusIcon({ status, className }: StatusIconProps) {
    const category: StatusCategory = status?.category ?? "backlog"
    return (
        <svg
            viewBox="0 0 14 14"
            role="img"
            aria-label={status?.name ?? "No status"}
            className={cn("size-3.5 shrink-0", statusColor[category], className)}
        >
            <circle
                cx="7"
                cy="7"
                r={STATUS_R}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeDasharray={category === "backlog" ? "1.6 1.6" : undefined}
            />
            {category === "started" && (
                <circle
                    cx="7"
                    cy="7"
                    r={STATUS_FILL_R}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeDasharray={`${(status?.startedFill ?? HALF_FILL) * STATUS_FILL_CIRCUMFERENCE} ${STATUS_FILL_CIRCUMFERENCE}`}
                    transform="rotate(-90 7 7)"
                />
            )}
            {category === "completed" && (
                <>
                    <circle cx="7" cy="7" r={STATUS_R} fill="currentColor" />
                    <path
                        d="M4.5 7.2 6.2 8.8 9.5 5.4"
                        fill="none"
                        stroke="var(--level-0)"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    />
                </>
            )}
            {(category === "canceled" || category === "duplicate") && (
                <>
                    <circle cx="7" cy="7" r={STATUS_R} fill="currentColor" />
                    <path d="M5 5l4 4M9 5l-4 4" stroke="var(--level-0)" strokeWidth="1.5" strokeLinecap="round" />
                </>
            )}
        </svg>
    )
})

export const PRIORITY_LABELS = ["No priority", "Urgent", "High", "Medium", "Low"] as const

const PRIORITY_BARS = [0, 1, 2] as const

export type PriorityIconProps = { priority: number; className?: string }

export const PriorityIcon = memo(function PriorityIcon({ priority, className }: PriorityIconProps) {
    if (priority === 1) {
        return (
            <svg
                viewBox="0 0 14 14"
                role="img"
                aria-label={PRIORITY_LABELS[1]}
                className={cn("size-3.5 shrink-0 text-urgent", className)}
            >
                <rect x="1" y="1" width="12" height="12" rx="3" fill="currentColor" />
                <path d="M7 3.8v4M7 10v.2" stroke="var(--level-0)" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
        )
    }
    const bars = priority >= 2 && priority <= 4 ? 5 - priority : 0
    return (
        <svg
            viewBox="0 0 14 14"
            role="img"
            aria-label={PRIORITY_LABELS[priority] ?? PRIORITY_LABELS[0]}
            className={cn("size-3.5 shrink-0 text-fg-secondary", className)}
        >
            {bars === 0 ? (
                <path
                    d="M2.5 7h2M6 7h2M9.5 7h2"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    opacity="0.6"
                />
            ) : (
                PRIORITY_BARS.map((i) => (
                    <rect
                        key={i}
                        x={2 + i * 4}
                        y={9 - i * 3}
                        width="2.5"
                        height={3 + i * 3}
                        rx="0.8"
                        fill="currentColor"
                        opacity={i < bars ? 1 : 0.25}
                    />
                ))
            )}
        </svg>
    )
})

export const TYPE_LABELS: Record<IssueType, string> = { bug: "Bug", task: "Task" }

export type TypeIconProps = { type: IssueType; className?: string }

export const TypeIcon = memo(function TypeIcon({ type, className }: TypeIconProps) {
    const Glyph = type === "bug" ? Bug : CircleCheck
    return (
        <Glyph
            role="img"
            aria-label={TYPE_LABELS[type]}
            className={cn("size-3.5 shrink-0", type === "bug" ? "text-urgent" : "text-fg-secondary", className)}
        />
    )
})
