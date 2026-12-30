import { samplePlan, samplePlanSession } from "../plans-sample"
import type { FactKind, FactSource, PlanFact } from "./facts-data"

const CREATED_AT = "2026-12-23T09:00:00Z"
const LONG_REPEATS = 4

const fact = (
    plan_item_id: string,
    kind: FactKind,
    text: string,
    source: FactSource | null = null,
    is_pinned = false,
): PlanFact => ({ plan_item_id, kind, text, source, is_pinned, is_saved_as_memory: false, created_at: CREATED_AT })

const { session_id } = samplePlanSession
const firstMessage = { entry_id: "plan-1", session_id, label: "Alex: Couriers lose signal…" }
const firstReply = { entry_id: "plan-2", session_id, label: "Agent: I drafted two epics…" }

export const sampleFacts: PlanFact[] = [
    fact("fact-search", "decision", "Search and conflicts with the depot come later", firstReply),
    fact("fact-shift", "decision", "The app works offline for a whole shift", firstMessage, true),
    fact("fact-duplicate", "constraint", "A delivery must never reach the depot twice", null, true),
    fact("fact-android", "constraint", "Background work stops after 10 minutes on Android", {
        url: "https://developer.android.com/develop/background-work",
        title: "Background work, Android developers",
    }),
    fact("fact-user", "user", "Couriers in tunnels and basements lose the signal for up to an hour", firstMessage),
    fact("fact-metric", "metric", "A courier has 80 to 120 stops in a shift"),
    fact("fact-storage", "risk", "Photos fill the phone before the shift ends"),
    fact("fact-keep", "question", "How long do we keep saved deliveries?"),
    fact("fact-same-stop", "question", "Do two people ever change the same stop?", firstReply),
]

export const longFacts: PlanFact[] = [
    fact(
        "fact-long",
        "question",
        `${"What happens to a parcel that the courier hands to a neighbor while the phone has no signal ".repeat(LONG_REPEATS).trim()}?`,
        {
            url: "https://example.com/a",
            title: "A web page with a very long title about parcels, neighbors, lockers and pickup points",
        },
        true,
    ),
    fact("fact-unbroken", "constraint", "https://depot.example.com/".padEnd(200, "deliveries")),
    fact("fact-unsafe", "risk", "The address of this source is not a web page, so it does not open", {
        url: "javascript:alert(1)",
        title: "Source that does not open",
    }),
]

/** What each plan starts with in the mock server. */
export const factsByPlan: Record<string, PlanFact[]> = { [samplePlan.plan_id]: sampleFacts }
