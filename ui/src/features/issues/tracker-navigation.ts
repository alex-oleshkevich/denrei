import { createContext, type RefObject } from "react"

export type IssueFocus = { focus_issue_id: string; applied: RefObject<boolean | null> }

export const TrackerNavigation = createContext<{
    openIssue(key: string, issueId?: string): void
    openEpic(epicId: string): void
    close(): void
} | null>(null)
