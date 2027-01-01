import { sampleMembers, sampleUser } from "@/test/sample-data"
import type { EpicActivityData, EpicCommentData } from "./epic-feed-data"

const GRACE = sampleMembers[1]?.user_id ?? ""

const entry = (index: number, actor_id: string, kind: string, data: Record<string, unknown>): EpicActivityData => ({
    activity_id: `01900000-0000-7000-8000-0000000007a${index}`,
    epic_id: "e1",
    actor_id,
    kind,
    data,
    created_at: `2026-12-0${index}T09:00:00Z`,
})

export const sampleEpicActivity: EpicActivityData[] = [
    entry(1, sampleUser.user_id, "epic.created", {}),
    entry(2, sampleUser.user_id, "epic.changed", { field: "lead_id", to: GRACE }),
    entry(3, GRACE, "epic.changed", { field: "target_date", to: "2026-12-20" }),
    entry(5, GRACE, "epic.page_removed", { page_id: "gone" }),
]

export const sampleEpicComment = (index: number, author_id: string, body: string): EpicCommentData => ({
    comment_id: `01900000-0000-7000-8000-0000000007c${index}`,
    epic_id: "e1",
    author_id,
    body,
    created_at: `2026-12-0${index}T12:00:00Z`,
    updated_at: `2026-12-0${index}T12:00:00Z`,
})

export const sampleEpicComments: EpicCommentData[] = [
    sampleEpicComment(4, GRACE, "Blocked on the retry design."),
    sampleEpicComment(6, sampleUser.user_id, "Retry design done; **sync** is next."),
]
