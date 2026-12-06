import type { ProjectData } from "@/features/projects"
import type { IssueData } from "./issues-data"

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS
const WEEK_MS = 7 * DAY_MS

export const issueKey = (project: Pick<ProjectData, "key">, issue: Pick<IssueData, "number">) =>
    `${project.key}-${issue.number}`

export function timeAgo(timestamp: string, now = Date.now()): string {
    const elapsed = Math.max(0, now - Date.parse(timestamp))
    if (elapsed < MINUTE_MS) return "now"
    if (elapsed < HOUR_MS) return `${Math.floor(elapsed / MINUTE_MS)}m`
    if (elapsed < DAY_MS) return `${Math.floor(elapsed / HOUR_MS)}h`
    if (elapsed < 4 * WEEK_MS) return `${Math.floor(elapsed / DAY_MS)}d`
    return new Date(timestamp).toLocaleDateString("en-US", { month: "short", day: "numeric" })
}
