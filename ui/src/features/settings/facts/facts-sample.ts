import type { FactData } from "./facts-data"

const PROJECT_ID = "01900000-0000-7000-8000-0000000000b3"
const SAM = { user_id: "01900000-0000-7000-8000-0000000000a2", name: "Sam Rivera" }
const ANA = { user_id: "01900000-0000-7000-8000-0000000000a1", name: "Ana Petrova" }

const fact = (index: number, change: Partial<FactData>): FactData => ({
    fact_id: `01900000-0000-7000-8000-00000000f${String(index).padStart(3, "0")}`,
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

export const REPLACED_FACT_TEXT = "Webhooks retry for 24 hours."
export const LONG_FACT_TEXT =
    "Refunds over 500 dollars need a second approver, and the approver must not be the person who issued the original charge, because the audit team flags those pairs every quarter."

export const sampleFacts: FactData[] = [
    fact(1, {
        text: "Agents have no roles, only labels.",
        is_pinned: true,
        source: {
            kind: "issue",
            issue_id: "01900000-0000-7000-8000-0000000000c1",
            key: "PAY-12",
            title: "Agent roles",
        },
    }),
    fact(2, { text: "Card payments retry 3 times, then fail.", author: ANA }),
    fact(3, { text: REPLACED_FACT_TEXT, superseded_by: "01900000-0000-7000-8000-00000000f002" }),
    fact(4, { kind: "constraint", text: "Postgres is the only database." }),
    fact(5, { kind: "constraint", text: LONG_FACT_TEXT, author: ANA }),
    fact(6, {
        kind: "risk",
        text: "The card processor rate limits us at 50 requests a second.",
        source: { kind: "epic", epic_id: "01900000-0000-7000-8000-0000000000d1", title: "Checkout v2" },
    }),
    fact(7, { kind: "question", text: "Do refunds count against the monthly payout?" }),
]
