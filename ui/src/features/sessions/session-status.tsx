import { cn } from "@denrei/kit/lib/utils"
import { memo } from "react"
import type { SessionStatus } from "./sessions-data"

export const STATUS_LABEL: Record<SessionStatus, string> = {
    idle: "Idle",
    running: "Running",
    asking: "Asking",
    error: "Error",
    closed: "Closed",
}

const shownStatusOf = (status: SessionStatus, isRunnerOffline?: boolean) =>
    status === "running" && isRunnerOffline ? "idle" : status

const isShownOffline = (status: SessionStatus, isRunnerOffline?: boolean) =>
    Boolean(isRunnerOffline) && shownStatusOf(status, isRunnerOffline) === "idle"

export const statusLabelOf = (status: SessionStatus, isRunnerOffline?: boolean) =>
    isShownOffline(status, isRunnerOffline) ? "Offline" : STATUS_LABEL[status]

const STATUS_TONE: Record<SessionStatus, string> = {
    idle: "text-fg-secondary",
    running: "text-brand motion-safe:animate-pulse",
    asking: "text-status-started",
    error: "text-error",
    closed: "text-status-canceled",
}

const RADIUS = 5.5
const HALF_FILL_LENGTH = Math.PI * 3
const OFFLINE_DASHES = 8
const OFFLINE_DASH_SPACING = (2 * Math.PI * RADIUS) / OFFLINE_DASHES

const MARK_PROPS = {
    fill: "none",
    stroke: "var(--level-0)",
    strokeWidth: "1.5",
    strokeLinecap: "round",
} as const

export type SessionStatusIconProps = { status: SessionStatus; isRunnerOffline?: boolean; className?: string }

export const SessionStatusIcon = memo(function SessionStatusIcon({
    status,
    isRunnerOffline,
    className,
}: SessionStatusIconProps) {
    const shownStatus = shownStatusOf(status, isRunnerOffline)
    const isFilled = status === "asking" || status === "error" || status === "closed"

    return (
        <svg
            viewBox="0 0 14 14"
            role="img"
            aria-label={statusLabelOf(status, isRunnerOffline)}
            className={cn("size-3.5 shrink-0", STATUS_TONE[shownStatus], className)}
        >
            <circle
                cx="7"
                cy="7"
                r={RADIUS}
                fill={isFilled ? "currentColor" : "none"}
                stroke="currentColor"
                strokeWidth="1.5"
                strokeDasharray={
                    isShownOffline(status, isRunnerOffline)
                        ? `${OFFLINE_DASH_SPACING / 2} ${OFFLINE_DASH_SPACING / 2}`
                        : undefined
                }
            />
            {shownStatus === "running" && (
                <circle
                    cx="7"
                    cy="7"
                    r="1.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeDasharray={`${HALF_FILL_LENGTH} ${2 * HALF_FILL_LENGTH}`}
                    transform="rotate(-90 7 7)"
                />
            )}
            {status === "asking" && (
                <>
                    <path d="M5.6 5.6a1.5 1.5 0 1 1 2.4 1.2c-.7.5-1 .8-1 1.4" {...MARK_PROPS} />
                    <circle cx="7" cy="9.9" r=".8" fill="var(--level-0)" />
                </>
            )}
            {status === "error" && (
                <>
                    <path d="M7 4.2v3.4" {...MARK_PROPS} />
                    <circle cx="7" cy="9.8" r=".8" fill="var(--level-0)" />
                </>
            )}
            {status === "closed" && <path d="M4.8 7h4.4" {...MARK_PROPS} />}
        </svg>
    )
})

export type SessionStatusLabelProps = { status: SessionStatus; isRunnerOffline?: boolean }

export const SessionStatusLabel = memo(function SessionStatusLabel({
    status,
    isRunnerOffline,
}: SessionStatusLabelProps) {
    return (
        <span className="flex min-w-0 items-center gap-1.5 text-fg-secondary text-ui">
            <SessionStatusIcon status={status} isRunnerOffline={isRunnerOffline} />
            <span className="truncate">{statusLabelOf(status, isRunnerOffline)}</span>
        </span>
    )
})
