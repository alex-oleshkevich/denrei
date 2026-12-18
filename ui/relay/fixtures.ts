import { samplePage } from "@/features/pages/pages-sample"
import { liveSync } from "@/lib/live"
import {
    sampleActivity,
    sampleComments,
    sampleConfigs,
    sampleCriteria,
    sampleEpics,
    sampleIssuesFor,
    sampleLabels,
    sampleMembers,
    sampleProjects,
    sampleRunners,
    sampleStatuses,
    sampleUser,
} from "@/test/sample-data"

function fixtureAt<T>(items: readonly T[], index: number): T {
    const item = items[index]
    if (item === undefined) throw new Error(`Missing Relay fixture at index ${index}`)
    return item
}

export const viewer = { ...sampleUser, name: "Mina Park", email: "mina@example.com" }
const atlas = "01900000-0000-7000-8000-0000000000a5"
const members = [
    { ...sampleMembers[0], name: viewer.name, email: viewer.email },
    { ...sampleMembers[1], name: "Luca Rossi", email: "luca@example.com" },
    { ...sampleMembers[2], name: "Emi Chen", email: "emi@example.com" },
    { ...sampleMembers[2], user_id: atlas, name: "Atlas", email: "atlas@agents.invalid", kind: "agent" },
]
const mina = viewer.user_id
const luca = fixtureAt(sampleMembers, 1).user_id
const emi = fixtureAt(sampleMembers, 2).user_id
const runners = [{ ...sampleRunners[0], agent_user_id: atlas, agent_name: "Atlas", state: "working" }]
const mobile = fixtureAt(sampleProjects, 1)
const epic = { ...sampleEpics[0], epic_id: "01900000-0000-7000-8000-0000000000e1", lead_id: luca }
const pages = ["Mobile release checklist", "Offline checkout"].map((title, i) =>
    samplePage(101 + i, { title, home: mobile.key, project_id: mobile.project_id }),
)
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

const rows: [string, string, number, string | null, string[], boolean?][] = [
    ["Keep a local copy of the cart", "Done", 2, luca, ["iOS"]],
    ["Retry cart sync after reconnecting", "In Progress", 2, emi, ["Backend"], true],
    ["Show an offline notice at checkout", "In Review", 3, mina, ["Frontend"]],
    ["Keep shipping details when the app restarts", "Testing", 3, emi, ["iOS"]],
    ["Restore the cart when checkout goes offline", "In Progress", 1, luca, ["Bug", "iOS"], true],
    ["Reject stale cart revisions on the server", "In Review", 2, emi, ["Backend"], true],
    ["Enable express checkout for returning shoppers", "Todo", 3, mina, ["Frontend"]],
    ["Test checkout on a slow connection", "Todo", 2, luca, ["Performance"]],
    ["Cart empties after switching to airplane mode", "Duplicate", 3, mina, ["Bug"]],
    ["Support offline shopping", "In Progress", 2, mina, []],
    ["Defer thumbnail decoding while scrolling", "Testing", 3, emi, ["Performance", "iOS"]],
    ["Fix the total after removing a coupon", "In Progress", 2, luca, ["Bug", "Frontend"]],
    ["Remember the last pickup location", "Backlog", 4, null, []],
    ["Add a shipping estimate to the cart", "Todo", 3, null, ["Frontend"]],
    ["Cache the product catalog on device", "Done", 3, emi, ["Performance"]],
    ["Replace the legacy payment sheet", "Backlog", 0, luca, ["iOS"]],
]
const issues = sampleIssuesFor(rows.length)
const byNumber = (number: number) => fixtureAt(issues, issues.length - number)
const main = byNumber(12)
const { issue_id } = main
issues.forEach((issue, i) => {
    const [title, status, priority, assignee_id, labels, delegated] = fixtureAt(rows, i)
    Object.assign(issue, {
        title,
        priority,
        assignee_id,
        type: labels.includes("Bug") ? "bug" : "task",
        status_id: sampleStatuses.find((s) => s.name === status)?.status_id,
        label_ids: sampleLabels.filter((l) => labels.includes(l.name)).map((l) => l.label_id),
        delegate_id: delegated ? atlas : null,
        epic_id: issue.number >= 7 ? epic.epic_id : null,
        parent_id: issue.number >= 14 ? issue_id : null,
        created_at: ago((i + 1) * 1440),
        updated_at: ago(68 * i + 9),
    })
})
main.parent_id = byNumber(7).issue_id
main.updated_at = ago(5)
main.description = `Switching to airplane mode on the payment screen clears the cart. Keep the **last saved cart** on the device until the server confirms the order.

### Steps to reproduce

1. Add two items and open checkout.
2. Turn on airplane mode and return to the cart.

The cart should still show both items. See [[page:${fixtureAt(pages, 1).page_id}]] for the recovery flow.`
byNumber(9).description = `Cover the recovery path in [[issue:${issue_id}]] on both Wi-Fi and cellular.`

const targets = issues.map((issue) => ({
    ...issue,
    key: `MOB-${issue.number}`,
    category: sampleStatuses.find((s) => s.status_id === issue.status_id)?.category,
}))
const links = [
    ["blocked_by", "blocks", 11],
    ["blocks", "blocked_by", 10],
    ["related", "related", 13],
    ["duplicates", "duplicate_of", 8],
] as const
const criteriaText = [
    "Keep the items and quantities after a restart.",
    "Restore the cart without a network connection.",
    "Send the order only once when the connection returns.",
    "Clear the saved cart after the order succeeds.",
]
const criteria = sampleCriteria.map((c, i) => ({ ...c, text: criteriaText[i] }))
const screenshot = { file_id: "f-shot", name: "offline-checkout.png", mime: "image/png", size: 29365 }
const references = [
    {
        reference_id: "r-shot",
        file_id: screenshot.file_id,
        url: null,
        name: screenshot.name,
        kind: "image",
        summary: "Cart after losing the connection",
        added_by: mina,
    },
    {
        reference_id: "r-link",
        file_id: null,
        url: "https://docs.stripe.com/api/idempotent_requests",
        name: "Stripe API",
        kind: "link",
        summary: "Retrying a payment safely",
        added_by: emi,
    },
]
const activity = [
    { ...sampleActivity[0], issue_id, created_at: main.created_at },
    {
        ...sampleActivity[1],
        issue_id,
        created_at: ago(130),
        data: { field: "status_id", from: fixtureAt(sampleStatuses, 1).status_id, to: main.status_id },
    },
]
const comments = [
    {
        ...sampleComments[0],
        issue_id,
        created_at: ago(185),
        body: `Reproduced on iOS. [[user:${emi}]], can we reuse the address cache from [[issue:${byNumber(13).issue_id}]]?`,
    },
    {
        ...sampleComments[1],
        issue_id,
        created_at: ago(48),
        author_id: emi,
        body: "Yes. Save the cart revision alongside the items so a retry can detect a newer cart.",
        reactions: { "👍": [luca] },
    },
    {
        ...sampleComments[2],
        issue_id,
        created_at: main.updated_at,
        author_id: atlas,
        body: "The cart now survives a restart. I can still trigger a second payment request by reconnecting twice.",
        files: [screenshot],
    },
]

const workspace = "/api/workspaces/acme"
const project = `${workspace}/projects/${mobile.project_id}`
const routes = new Map<string, unknown>([
    ["/api/config", sampleConfigs.password],
    ["/api/me", viewer],
    [`${workspace}/projects`, sampleProjects],
    [`${workspace}/favorites`, pages],
    [`${workspace}/members`, { members, invitations: [] }],
    [`${workspace}/runners`, runners],
    [`${workspace}/labels`, sampleLabels],
    [`${workspace}/issues`, targets],
    [
        `${workspace}/link-targets`,
        pages.map((p) => ({ id: p.page_id, title: p.title, home: p.home, state: "live", kind: "page" })),
    ],
    [`${project}/issues`, issues],
    [`${project}/statuses`, sampleStatuses],
    [`${project}/epics`, [epic]],
    [`${workspace}/files/${screenshot.file_id}`, { ...screenshot, url: "/relay/relay-screen.png" }],
])
for (const issue of issues) {
    const root = `${project}/issues/${issue.issue_id}`
    const focus = issue === main
    const relations = links
        .filter(([, , other]) => focus || issue.number === other)
        .map(([kind, reverse, other]) => ({
            kind: focus ? kind : reverse,
            issue: targets.find((t) => t.number === (focus ? other : main.number)),
        }))
    routes.set(`${root}/relations`, { issue_id: issue.issue_id, relations })
    routes.set(`${root}/criteria`, { issue_id: issue.issue_id, criteria: focus ? criteria : [] })
    routes.set(`${root}/references`, { issue_id: issue.issue_id, references: focus ? references : [] })
    routes.set(
        `${root}/mentioned-in`,
        focus
            ? {
                  pages: [pages[0]],
                  issues: targets.filter((t) => t.number === 9),
                  epics: [{ ...epic, home: mobile.key }],
              }
            : { pages: [], issues: [], epics: [] },
    )
    routes.set(`${root}/comments`, focus ? comments : [])
    routes.set(`${root}/activity`, focus ? activity : [])
}

export function installFixtures() {
    liveSync.connect = () => () => {}
    const fetchAsset = window.fetch.bind(window)
    window.fetch = async (input, init) => {
        const request = input instanceof Request ? input : undefined
        const url = new URL(request?.url ?? String(input), "http://preview.invalid")
        if (!url.pathname.startsWith("/api/")) return fetchAsset(input, init)
        if ((init?.method ?? request?.method ?? "GET") !== "GET") {
            return Response.json({ message: "This preview is read-only." }, { status: 405 })
        }
        if (url.pathname === `${workspace}/search`) {
            const query = url.searchParams.get("q")?.toLowerCase() ?? ""
            return Response.json({
                issues: targets.filter((t) => `${t.key} ${t.title}`.toLowerCase().includes(query)),
                epics: [],
                pages: [],
                sessions: [],
            })
        }
        if (routes.has(url.pathname)) return Response.json(routes.get(url.pathname))
        return Response.json({ message: "This page is outside the preview." }, { status: 404 })
    }
}
