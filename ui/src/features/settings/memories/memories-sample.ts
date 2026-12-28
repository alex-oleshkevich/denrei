import type { MemoryData } from "./memories-data"
import { MEMORY_KINDS } from "./memory-search"

const PROJECT_ID = "01900000-0000-7000-8000-0000000000b3"
const SAM = { user_id: "01900000-0000-7000-8000-0000000000a2", name: "Sam Rivera" }
const ANA = { user_id: "01900000-0000-7000-8000-0000000000a1", name: "Ana Petrova" }

const memory = (index: number, change: Partial<MemoryData>): MemoryData => ({
    memory_id: `01900000-0000-7000-8000-00000000f${String(index).padStart(3, "0")}`,
    project_id: PROJECT_ID,
    kind: "decision",
    text: "",
    is_pinned: false,
    author: SAM,
    source: null,
    superseded_by: null,
    created_at: `2026-12-0${index}T09:00:00Z`,
    updated_at: `2026-12-0${index}T09:00:00Z`,
    ...change,
})

export const REPLACED_MEMORY_TEXT = "Webhooks retry for 24 hours."
export const LONG_MEMORY_TEXT =
    "Refunds over 500 dollars need a second approver, and the approver must not be the person who issued the original charge, because the audit team flags those pairs every quarter."

export const sampleMemories: MemoryData[] = [
    memory(1, {
        text: "Agents have no roles, only labels.",
        is_pinned: true,
        source: {
            kind: "issue",
            issue_id: "01900000-0000-7000-8000-0000000000c1",
            key: "PAY-12",
            title: "Agent roles",
        },
    }),
    memory(2, { text: "Card payments retry 3 times, then fail.", author: ANA }),
    memory(3, { text: REPLACED_MEMORY_TEXT, superseded_by: "01900000-0000-7000-8000-00000000f002" }),
    memory(4, { kind: "constraint", text: "Postgres is the only database." }),
    memory(5, { kind: "constraint", text: LONG_MEMORY_TEXT, author: ANA }),
    memory(6, {
        kind: "risk",
        text: "The card processor rate limits us at 50 requests a second.",
        source: { kind: "epic", epic_id: "01900000-0000-7000-8000-0000000000d1", title: "Checkout v2" },
    }),
    memory(7, { kind: "question", text: "Do refunds count against the monthly payout?" }),
]

const MANY_MEMORIES_COUNT = 1000

export const manyMemories: MemoryData[] = Array.from({ length: MANY_MEMORIES_COUNT }, (_, index) =>
    memory(index % 9, {
        memory_id: `01900000-0000-7000-8000-${String(index).padStart(12, "0")}`,
        kind: MEMORY_KINDS[index % MEMORY_KINDS.length],
        text: `Memory number ${index + 1} about how the project works.`,
        is_pinned: index % 25 === 0,
    }),
)
