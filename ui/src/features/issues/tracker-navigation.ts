import { createContext } from "react"

export const TrackerNavigation = createContext<{
    openIssue(key: string, issueId?: string): void
    openEpic(epicId: string): void
    close(): void
} | null>(null)
