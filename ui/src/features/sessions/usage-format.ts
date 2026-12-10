import { ago } from "@/lib/dates"
import {
    CONTEXT_FULL_PERCENT,
    CONTEXT_WARNING_PERCENT,
    type ContextUsage,
    QUOTA_WARNING_PERCENT,
    type QuotaWindow,
    type SessionSummary,
} from "./sessions-data"

const THOUSAND = 1000
const MILLION = 1_000_000
const MILLION_ROUNDING_EDGE = 999_950
const PERCENT = 100

export type UsageLevel = "normal" | "warning" | "full"

const withOneDecimal = (value: number) => value.toFixed(1).replace(/\.0$/, "")

export function tokens(count: number): string {
    if (count < THOUSAND) return String(Math.round(count))
    if (count < MILLION_ROUNDING_EDGE) return `${withOneDecimal(count / THOUSAND)}k`
    return `${withOneDecimal(count / MILLION)}M`
}

export const percentOf = (part: number, whole: number) => Math.round((part / whole) * PERCENT)

export function contextLevel(context: ContextUsage): UsageLevel {
    const percent = (context.used_tokens / context.window_tokens) * PERCENT
    if (percent >= CONTEXT_FULL_PERCENT) return "full"
    return percent >= CONTEXT_WARNING_PERCENT ? "warning" : "normal"
}

export function quotaLevel(window: QuotaWindow): UsageLevel {
    if (window.state === "hit") return "full"
    const isNear = window.state === "warning" || (window.used_percent ?? 0) >= QUOTA_WARNING_PERCENT
    return isNear ? "warning" : "normal"
}

export function costText(costUsd: number | null): string {
    if (costUsd === null) return "–"
    return costUsd.toLocaleString("en-US", { style: "currency", currency: "USD" })
}

const clock = new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short" })

/** "14:00" today, "Mon 09:00" on another day. */
export function resetTime(iso: string, now = Date.now()): string {
    const date = new Date(iso)
    const time = clock.format(date)
    return date.toDateString() === new Date(now).toDateString() ? time : `${weekday.format(date)} ${time}`
}

export const asOfText = (reportedAt: string) => `As of ${ago(reportedAt)}`

export function rowUsageText({ cost_usd, tokens: tokenUsage }: SessionSummary): string {
    if (cost_usd !== null) return costText(cost_usd)
    return tokenUsage ? `${tokens(tokenUsage.input + tokenUsage.output)} tokens` : ""
}
