import { HttpResponse, http } from "msw"
import { mockLoopPreview, sampleLoop } from "@/features/loops/loops-sample"
import { linkClass } from "@/features/overview/overview-blocks"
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
    title: "Checkout is almost ready, and two pieces of work wait for your review.",
    blocks: [
        {
            type: "text",
            text: "The team finished [paying with a saved card](issue:MOB-41) yesterday. [New checkout](epic:01900000-0000-7000-8000-00000000e001) now needs only the receipt screen, so it can still ship with [the January release](release:01900000-0000-7000-8000-00000000d001).",
        },
        {
            type: "text",
            text: "Guest invites slowed down: the agent waits for your answer on who may invite guests. Everything else moves on time.",
        },
        {
            type: "news",
            items: [
                {
                    text: "Receipts by email are ready for review in [pull request #91](pull_request:01900000-0000-7000-8000-00000000f001).",
                    at: hoursAgo(3),
                },
                { text: "The app icon set for dark mode is done.", at: hoursAgo(9) },
                {
                    text: "[Onboarding](epic:01900000-0000-7000-8000-00000000e003) started this week, with five issues planned.",
                    at: hoursAgo(26),
                },
                {
                    text: "A link to [something that was deleted](epic:01900000-0000-7000-8000-00000000e999) stays plain text.",
                },
            ],
        },
        { type: "goals", epic_ids: [CHECKOUT, GUESTS, ONBOARDING, OFFLINE] },
        { type: "pull_requests", aside: true, pull_request_ids: [PR_RECEIPTS, PR_GUESTS, PR_ICONS] },
        { type: "releases", aside: true, release_ids: [RELEASE_JAN, RELEASE_DEC, RELEASE_LATER] },
    ],
    written_at: hoursAgo(2),
    author: { user_id: "agent-claude", name: "Claude" },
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
            title: "Refund a payment in part from the order page, with a note for the customer that explains the reason",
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
    ...overrides,
})

export const unwrittenOverview = sampleOverview({
    title: null,
    blocks: [],
    written_at: null,
    author: null,
    loop: null,
    epics: [],
    pull_requests: [],
    releases: [],
})

export const sampleProjectNames = Object.fromEntries(sampleProjects.map(({ key, name }) => [key, name]))

export const sampleRenderLink = (label: string) => <span className={linkClass}>{label}</span>

export const mockWriterDialog = () => [
    ...mockAgentChoices(),
    http.get("/api/workspaces/:slug", () => HttpResponse.json({ ...sampleWorkspaces[0], timezone: "Europe/Warsaw" })),
    mockLoopPreview(),
]
