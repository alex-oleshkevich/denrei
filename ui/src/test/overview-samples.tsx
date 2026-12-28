import { HttpResponse, http } from "msw"
import { mockLoopPreview, sampleLoop } from "@/features/loops/loops-sample"
import type { OverviewView } from "@/features/overview/overview-data"
import { sampleProjects, sampleWorkspaces } from "./sample-data"
import { mockAgentChoices } from "./session-handlers"

const HOUR_MS = 3_600_000

const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR_MS).toISOString()

const CHECKOUT = "01900000-0000-7000-8000-00000000e001"
const GUESTS = "01900000-0000-7000-8000-00000000e002"
const ONBOARDING = "01900000-0000-7000-8000-00000000e003"
const OFFLINE = "01900000-0000-7000-8000-00000000e004"
const PR_RECEIPTS = "01900000-0000-7000-8000-00000000f001"
const PR_GUESTS = "01900000-0000-7000-8000-00000000f002"
const PR_ICONS = "01900000-0000-7000-8000-00000000f003"
const RELEASE_JAN = "01900000-0000-7000-8000-00000000d001"
const RELEASE_DEC = "01900000-0000-7000-8000-00000000d002"
const RELEASE_LATER = "01900000-0000-7000-8000-00000000d003"

export const overviewLoop = sampleLoop({
    loop_id: "loop-overview",
    title: "Overview of Mobile app",
    instructions: "Write the Denrei Overview of Mobile app (MOB).",
    recurrence: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=8;BYMINUTE=0",
    last_run: { session_id: "session-1", status: "idle", started_at: hoursAgo(2), is_runner_offline: false },
})

export const sampleOverview = (overrides: Partial<OverviewView> = {}): OverviewView => ({
    title: "Checkout is almost ready for the January release.",
    blocks: [
        {
            type: "list",
            heading: "Now",
            items: [
                { text: "Receipt screen", link: `epic:${CHECKOUT}` },
                { text: "Who may invite guests", link: `epic:${GUESTS}` },
            ],
        },
        {
            type: "list",
            heading: "Next",
            items: [
                { text: "Onboarding for new shops", link: `epic:${ONBOARDING}` },
                { text: "Gift cards", link: "epic:01900000-0000-7000-8000-00000000e999" },
            ],
        },
        {
            type: "list",
            heading: "Done",
            items: [
                { text: "Pay with a saved card", link: "issue:MOB-41" },
                { text: "Receipts by email", link: `pull_request:${PR_RECEIPTS}` },
                { text: "Dark mode icons" },
            ],
        },
        { type: "goals", epic_ids: [CHECKOUT, GUESTS, ONBOARDING, OFFLINE] },
        { type: "pull_requests", aside: true, pull_request_ids: [PR_RECEIPTS, PR_GUESTS, PR_ICONS] },
        { type: "releases", aside: true, release_ids: [RELEASE_JAN, RELEASE_DEC, RELEASE_LATER] },
    ],
    written_at: hoursAgo(2),
    loop: overviewLoop,
    is_workspace_writer: false,
    waiting: [
        {
            kind: "review",
            issue_key: "MOB-44",
            title: "Send the receipt by email after each payment",
            project_key: "MOB",
            epic_id: CHECKOUT,
            since: hoursAgo(3),
            pull_requests: [{ number: 91, url: "https://github.com/acme/mobile/pull/91" }],
        },
        {
            kind: "answer",
            session_id: "session-2",
            title: "Who may invite guests to a shared cart?",
            agent_name: "Codex",
            project_key: "MOB",
            since: hoursAgo(5),
        },
        {
            kind: "review",
            issue_key: "PAY-12",
            title: "Refund part of a payment from the order page",
            project_key: "PAY",
            epic_id: null,
            since: hoursAgo(20),
            pull_requests: [
                { number: 204, url: "https://github.com/acme/payments/pull/204" },
                { number: 205, url: "https://github.com/acme/payments/pull/205" },
            ],
        },
    ],
    epics: [
        {
            epic_id: CHECKOUT,
            project_key: "MOB",
            title: "New checkout",
            state: "in_progress",
            done_count: 9,
            total_count: 10,
        },
        {
            epic_id: GUESTS,
            project_key: "MOB",
            title: "Guest invites",
            state: "in_progress",
            done_count: 3,
            total_count: 8,
        },
        {
            epic_id: ONBOARDING,
            project_key: "PAY",
            title: "Onboarding",
            state: "planned",
            done_count: 0,
            total_count: 5,
        },
        {
            epic_id: OFFLINE,
            project_key: "PAY",
            title: "Pay without a network connection",
            state: "done",
            done_count: 6,
            total_count: 6,
        },
    ],
    pull_requests: [
        {
            pull_request_id: PR_RECEIPTS,
            project_key: "MOB",
            title: "Send receipts by email",
            number: 91,
            url: "https://github.com/acme/mobile/pull/91",
            state: "open",
            updated_at: hoursAgo(3),
        },
        {
            pull_request_id: PR_GUESTS,
            project_key: "MOB",
            title: "Invite guests to a shared cart",
            number: 88,
            url: "https://github.com/acme/mobile/pull/88",
            state: "draft",
            updated_at: hoursAgo(30),
        },
        {
            pull_request_id: PR_ICONS,
            project_key: "PAY",
            title: "Dark mode icons",
            number: 86,
            url: "https://github.com/acme/payments/pull/86",
            state: "merged",
            updated_at: hoursAgo(9),
        },
    ],
    releases: [
        {
            release_id: RELEASE_JAN,
            project_key: "MOB",
            name: "January release",
            target_date: "2027-01-08",
            released_on: null,
        },
        {
            release_id: RELEASE_DEC,
            project_key: "MOB",
            name: "December fixes",
            target_date: "2026-12-20",
            released_on: "2026-12-20",
        },
        { release_id: RELEASE_LATER, project_key: "PAY", name: "Spring", target_date: null, released_on: null },
    ],
    projects: [
        { key: "MOB", name: "Mobile app", title: "Checkout is almost ready for the January release." },
        { key: "PAY", name: "Payments", title: "Refunds in part wait for your review." },
    ],
    ...overrides,
})

export const unwrittenOverview = sampleOverview({
    title: null,
    blocks: [],
    written_at: null,
    loop: null,
    epics: [],
    pull_requests: [],
    releases: [],
})

export const sampleProjectNames = Object.fromEntries(sampleProjects.map(({ key, name }) => [key, name]))

export const mockWriterDialog = () => [
    ...mockAgentChoices(),
    http.get("/api/workspaces/:slug", () => HttpResponse.json({ ...sampleWorkspaces[0], timezone: "Europe/Warsaw" })),
    mockLoopPreview(),
]
