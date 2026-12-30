import type { SessionDetail, SessionEntry } from "@/features/sessions"
import { sampleMembers, sampleProjects, sampleUser } from "@/test/sample-data"
import { sampleSessionDetails } from "@/test/session-samples"
import type { PlanIssue, PlanReply, PlanView } from "./plans-data"

const MINUTE_MS = 60_000
const HOUR_MINUTES = 60
const DAY_MINUTES = 1440
const LARGE_EPICS = 3
const LARGE_EPIC_ISSUES = 4

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * MINUTE_MS).toISOString()

const mobile = sampleProjects[1] ?? null
const [, grace] = sampleMembers
const me = { user_id: sampleUser.user_id, name: sampleUser.name }

const draft = (plan_item_id: string, epic_item_id: string, rest: Partial<PlanIssue>): PlanIssue => ({
    plan_item_id,
    epic_item_id,
    title: "",
    description: "",
    criteria: [],
    is_later: false,
    blocked_by: [],
    issue: null,
    ...rest,
})

export const samplePlan: PlanView = {
    plan_id: "plan-offline",
    title: "Work offline",
    project: mobile,
    owner: me,
    is_created: false,
    updated_at: minutesAgo(4),
    session_id: "session-plan",
    epics: [
        {
            plan_item_id: "epic-route",
            title: "Keep the route on the phone",
            description:
                "A courier starts the day on Wi-Fi and then drives through dead zones. The app must show today's stops with no signal.",
            epic: null,
        },
        {
            plan_item_id: "epic-sync",
            title: "Send deliveries when the signal is back",
            description:
                "Nothing a courier records may get lost, and the depot sees it as soon as the phone is online.",
            epic: null,
        },
    ],
    issues: [
        draft("issue-download", "epic-route", {
            title: "Download today's stops at the start of a shift",
            description: "Fetch the stops, the addresses and the delivery notes in one request when a shift starts.",
            criteria: [
                "Starting a shift on Wi-Fi saves every stop of the day",
                "The stop list opens in airplane mode",
                "A stop the depot adds later is saved the next time the phone is online",
            ],
        }),
        draft("issue-map", "epic-route", {
            title: "Show the map without a connection",
            description: "Save the map tiles along the route, not the whole city.",
            criteria: ["The route shows on the map in airplane mode", "Saved tiles are deleted when the shift ends"],
            blocked_by: ["issue-download"],
        }),
        draft("issue-banner", "epic-route", { title: "Tell the courier that the app is offline" }),
        draft("issue-search", "epic-route", {
            title: "Search saved stops by street",
            criteria: ["Typing a street name filters the saved stops"],
            is_later: true,
        }),
        draft("issue-queue", "epic-sync", {
            title: "Save a scan, photo or signature on the phone first",
            description: "Every delivery goes into a queue on the phone. The queue survives a restart.",
            criteria: ["A delivery recorded offline is still there after a restart"],
        }),
        draft("issue-send", "epic-sync", {
            title: "Send the waiting deliveries in order",
            criteria: ["Deliveries reach the depot in the order they were made", "A failed upload is tried again"],
            blocked_by: ["issue-queue", "issue-download"],
        }),
        draft("issue-conflict", "epic-sync", {
            title: "Settle a stop that the depot changed meanwhile",
            criteria: ["The courier sees what the depot changed and chooses"],
            is_later: true,
        }),
    ],
}

export const pickedPlan: PlanView = {
    ...samplePlan,
    epics: samplePlan.epics.map((epic, index) =>
        index === 0
            ? {
                  ...epic,
                  title: "Offline sync",
                  description: "Planned in the spring. Couriers lose the signal in basements and lifts.",
                  epic: { epic_id: "e1", project_key: "MOB", hue: "teal" },
              }
            : epic,
    ),
}

export const createdPlan: PlanView = {
    ...samplePlan,
    plan_id: "plan-photos",
    title: "Photo proof of delivery",
    is_created: true,
    updated_at: minutesAgo(2 * DAY_MINUTES),
    epics: samplePlan.epics.map((epic, index) => ({
        ...epic,
        epic: { epic_id: `epic-${index}`, project_key: "MOB", hue: index === 0 ? "teal" : "amber" },
    })),
    issues: samplePlan.issues.map((issue, index) => ({
        ...issue,
        issue: issue.is_later
            ? null
            : {
                  issue_id: `issue-${index}`,
                  key: `MOB-${142 + index}`,
                  status:
                      index === 0
                          ? { name: "Done", category: "completed" }
                          : index === 1
                            ? { name: "In Progress", category: "started" }
                            : { name: "Todo", category: "unstarted" },
              },
    })),
}

export const emptyPlan: PlanView = {
    ...samplePlan,
    plan_id: "plan-empty",
    title: "Tip the courier",
    project: null,
    updated_at: minutesAgo(HOUR_MINUTES),
    session_id: null,
    epics: [],
    issues: [],
}

export const longPlan: PlanView = {
    ...samplePlan,
    plan_id: "plan-long",
    title: "Let a courier hand a parcel to a neighbor, a locker or a pickup point when nobody opens the door and tell the customer where it went",
    owner: { user_id: grace?.user_id ?? me.user_id, name: grace?.name ?? me.name },
    updated_at: minutesAgo(3 * DAY_MINUTES),
    epics: samplePlan.epics.map((epic) => ({
        ...epic,
        title: `${epic.title}, and keep every note, photo and signature with it until the depot has confirmed that it has them`,
    })),
    issues: samplePlan.issues.map((issue) => ({
        ...issue,
        title: `${issue.title}, also when the phone restarts in the middle of it or the courier signs in on another phone`,
    })),
}

const LARGE_EPIC_TITLES = ["Plan the route", "Drive and deliver", "Close the shift"]
const LARGE_ISSUE_TITLES = ["Read the data", "Show it in the list", "Change it", "Tell the depot"]

export const largePlan: PlanView = {
    ...samplePlan,
    plan_id: "plan-large",
    title: "Rebuild the shift screens",
    epics: Array.from({ length: LARGE_EPICS }, (_, epic) => ({
        plan_item_id: `large-epic-${epic}`,
        title: LARGE_EPIC_TITLES[epic] ?? "",
        description: "",
        epic: null,
    })),
    issues: Array.from({ length: LARGE_EPICS * LARGE_EPIC_ISSUES }, (_, index) => {
        const epic = Math.floor(index / LARGE_EPIC_ISSUES)
        return draft(`large-issue-${index}`, `large-epic-${epic}`, {
            title: `${LARGE_ISSUE_TITLES[index % LARGE_EPIC_ISSUES]}: ${LARGE_EPIC_TITLES[epic]?.toLowerCase()}`,
            criteria: ["It works with no signal"],
        })
    }),
}

export const samplePlans = [samplePlan, emptyPlan, createdPlan, longPlan]

const idleSession = sampleSessionDetails.find(({ session_id }) => session_id === "session-2") as SessionDetail

const said = (entry_id: string, minutes: number) => ({
    entry_id,
    at: minutesAgo(minutes),
    sent_at: minutesAgo(minutes),
})

const planEntries: SessionEntry[] = [
    {
        kind: "prompt",
        ...said("plan-1", 12),
        author: me,
        text: "Couriers lose signal in tunnels and basements. I want the app to work offline for a whole shift.",
        attachments: [],
        is_queued: false,
        queue_position: 0,
        steer: null,
    },
    {
        kind: "reply",
        ...said("plan-2", 10),
        text: "I drafted two epics: one keeps the route on the phone, one sends deliveries when the signal is back.\n\nI put **search** and **conflicts with the depot** in Later, because a courier can work a shift without them. Do two people ever change the same stop?",
    },
]

export const samplePlanSession: SessionDetail = {
    ...idleSession,
    session_id: "session-plan",
    title: "Work offline",
    status: "idle",
    project: mobile,
    started_by: me,
    entries: planEntries,
}

const claude = { user_id: "01900000-0000-7000-8000-0000000007a1", name: "Claude Code" }

export const samplePlanReply: PlanReply = {
    change_id: "change-draft",
    prompt_entry_id: "plan-1",
    agent: claude,
    created_at: minutesAgo(11),
    board_item_ids: ["board-note"],
    has_facts: true,
}

/** From a terminal, and from an agent that has left the workspace. */
export const outsideChanges: PlanReply[] = [
    { ...samplePlanReply, change_id: "change-terminal", prompt_entry_id: null, created_at: minutesAgo(3) },
    {
        ...samplePlanReply,
        change_id: "change-old",
        prompt_entry_id: null,
        agent: null,
        created_at: minutesAgo(3 * DAY_MINUTES),
    },
]
