import type { ProjectData } from "@/features/projects"
import { sampleMembers, sampleProjects, sampleUser } from "@/test/sample-data"
import { createdPlan, samplePlan } from "../../plans-sample"
import type { Mockup, MockupComment, MockupVersion, ScreenContent } from "../design-types"
import { appBar, MOCKUP_TEMPLATES, type PartNode, partsOf } from "./mockup-templates"
import { DEVICES } from "./mockups-search"

const MINUTE_MS = 60_000
const HOUR_MINUTES = 60
const DAY_MINUTES = 1440
const MANY_MOCKUPS = 300
const FIRST_MANY_NUMBER = 100

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * MINUTE_MS).toISOString()

const me = { user_id: sampleUser.user_id, name: sampleUser.name }
const grace = { user_id: sampleMembers[1]?.user_id ?? "", name: sampleMembers[1]?.name ?? "" }

const refOf = (project: ProjectData | undefined) =>
    project ? { project_id: project.project_id, key: project.key, name: project.name } : null
const [api, mobile, payments] = sampleProjects.map(refOf)

const screen = (nodes: readonly PartNode[]): ScreenContent => ({ parts: partsOf(nodes), html: null })

const ACTION_ID = "component-action"

const queuedAction = (id: string, title: string, detail: string): PartNode => ({
    id,
    type: `own:${ACTION_ID}`,
    props: { "action-row.title": title, "action-row.detail": detail },
})

const queuedActions = [
    queuedAction("action-1", "Mark delivered, order 4821", "2 min"),
    queuedAction("action-2", "Scan parcel, order 4822", "5 min"),
    queuedAction("action-3", "Add a note, order 4820", "8 min"),
]

const stop = (id: string, title: string, description: string): PartNode => ({
    id,
    type: "Row",
    props: { title, description, detail: "", icon: "map-pin" },
})

const bannerNodes = (text: string): PartNode[] => [
    appBar("Today’s stops"),
    { id: "banner", type: "Banner", props: { text, tone: "warning", icon: "wifi-off" }, opens_id: "mockup-queue" },
    {
        id: "stops",
        type: "List",
        children: [
            stop("stop-1", "12 Harbor Street", "2 parcels, before 10:30"),
            stop("stop-2", "4 Mill Lane", "1 parcel, signature needed"),
            stop("stop-3", "88 Station Road", "3 parcels"),
        ],
    },
]

const queueNodes = (hint: string | null, footer: PartNode[]): PartNode[] => [
    appBar("Waiting to send", [
        { id: "state", type: "Pill", slot: "actions", props: { text: "Offline", icon: "wifi-off" } },
    ]),
    {
        id: "body",
        type: "Stack",
        props: { gap: "3", padding: "4" },
        children: [
            ...(hint ? [{ id: "hint", type: "Text", props: { text: hint } }] : []),
            { id: "queue", type: "List", children: queuedActions },
        ],
    },
    ...footer,
]

const retryButton: PartNode = {
    id: "footer",
    type: "Stack",
    props: { padding: "4" },
    children: [
        {
            id: "retry",
            type: "Button",
            props: { text: "Try again now", variant: "outline" },
            opens_id: "mockup-banner",
        },
    ],
}

const dispatcherNodes: PartNode[] = [
    {
        id: "split",
        type: "Stack",
        props: { direction: "row", gap: "0" },
        children: [
            {
                id: "nav",
                type: "Sidebar",
                children: [
                    { id: "nav-1", type: "SidebarItem", props: { label: "Couriers", icon: "truck", active: true } },
                    { id: "nav-2", type: "SidebarItem", props: { label: "Deliveries", icon: "package" } },
                    { id: "nav-3", type: "SidebarItem", props: { label: "Settings", icon: "settings" } },
                ],
            },
            {
                id: "main",
                type: "Stack",
                props: { gap: "4", padding: "6" },
                children: [
                    { id: "title", type: "Heading", props: { text: "Couriers", level: "title" } },
                    { id: "search", type: "SearchField", props: { placeholder: "Search couriers" } },
                    {
                        id: "couriers",
                        type: "Table",
                        props: {
                            columns: ["Courier", "Signal", "Last seen"],
                            rows: [
                                "Mira Patel | Online | Now",
                                "Jonas Weber | Offline | 12 min ago",
                                "Ada Okafor | Offline | 40 min ago",
                            ],
                        },
                    },
                ],
            },
        ],
    },
]

const actionNodes: PartNode[] = [
    {
        id: "action-row",
        type: "Row",
        props: {
            title: "Mark delivered, order 4821",
            description: "Waiting for a signal",
            detail: "2 min",
            icon: "clock",
            offered: ["title", "detail"],
        },
    },
]

const depotMapHtml = `<style>
body { margin: 0; font: 15px/1.4 system-ui, sans-serif; color: #1d2433; background: #eef2f6 }
header { padding: 16px 20px; background: #fff; border-bottom: 1px solid #d8dee8; font-weight: 600 }
.map { position: relative; height: 420px; background: repeating-linear-gradient(0deg, #dfe6ee 0 2px, transparent 2px 60px), repeating-linear-gradient(90deg, #dfe6ee 0 2px, transparent 2px 60px) }
.stop { position: absolute; width: 28px; height: 28px; margin: -14px; border-radius: 50%; display: grid; place-items: center; background: #2563eb; color: #fff; font-weight: 600 }
.saved { padding: 16px 20px; background: #fff }
@media (prefers-color-scheme: dark) { body { color: #e6e9ef; background: #14171d } header, .saved { background: #1c2027; border-color: #303640 } }
</style>
<header>Route map</header>
<div class="map"><span class="stop" style="left:22%;top:24%">1</span><span class="stop" style="left:58%;top:44%">2</span><span class="stop" style="left:74%;top:78%">3</span></div>
<p class="saved">The map of today's route is saved on this phone.</p>`

const comment = (comment_id: string, part_id: string | null, rest: Partial<MockupComment>): MockupComment => ({
    comment_id,
    part_id,
    x: 0.5,
    y: 0.5,
    body: "",
    author: me,
    is_resolved: false,
    created_at: minutesAgo(HOUR_MINUTES),
    ...rest,
})

export const sampleMockup = (mockup_id: string, rest: Partial<Mockup>): Mockup => ({
    mockup_id,
    kind: "screen",
    key: null,
    name: "",
    device: "phone",
    content: screen([]),
    plan: { plan_id: samplePlan.plan_id, title: samplePlan.title },
    project: mobile ?? null,
    variant_of_id: null,
    source_path: null,
    approved_version: null,
    is_changed_since_approval: false,
    comments: [],
    updated_at: minutesAgo(HOUR_MINUTES),
    ...rest,
})

export const bannerMockup = sampleMockup("mockup-banner", {
    key: "MCK-1",
    name: "Offline banner",
    content: screen(bannerNodes("Your deliveries are saved on this phone. They are sent when the signal is back.")),
    approved_version: 2,
    updated_at: minutesAgo(3 * HOUR_MINUTES),
})

export const queueMockup = sampleMockup("mockup-queue", {
    key: "MCK-2",
    name: "Queued actions",
    content: screen(queueNodes("These are sent in this order when the signal is back.", [retryButton])),
    comments: [
        comment("comment-age", "action-1", {
            x: 0.86,
            body: "The age is easy to miss. Make it stand out when an action waits longer than an hour.",
            author: grace,
        }),
        comment("comment-empty", null, { x: 0.5, y: 0.72, body: "What does this look like when nothing waits?" }),
        comment("comment-count", "waiting-count", {
            body: "Say how many actions wait.",
            author: grace,
            created_at: minutesAgo(DAY_MINUTES),
        }),
        comment("comment-retry", "retry", {
            body: "“Retry” sounds like something failed.",
            is_resolved: true,
            created_at: minutesAgo(DAY_MINUTES),
        }),
    ],
    updated_at: minutesAgo(12),
})

export const queueVariant = sampleMockup("mockup-queue-b", {
    key: "MCK-3",
    name: "Queued actions B",
    content: screen([
        ...queueNodes(null, []),
        {
            id: "calm",
            type: "Banner",
            props: { text: "Nothing is lost. We send it when you are back online.", tone: "info", icon: "cloud-off" },
        },
    ]),
    variant_of_id: queueMockup.mockup_id,
    updated_at: minutesAgo(HOUR_MINUTES),
})

export const dispatcherMockup = sampleMockup("mockup-dispatcher", {
    key: "MCK-4",
    name: "Dispatcher view",
    device: "desktop",
    content: screen(dispatcherNodes),
    updated_at: minutesAgo(DAY_MINUTES),
})

export const htmlMockup = sampleMockup("mockup-map", {
    key: "MCK-5",
    name: "Route map",
    content: { parts: null, html: depotMapHtml },
    comments: [comment("comment-stop", null, { x: 0.58, y: 0.27, body: "Show the next stop in another color." })],
    updated_at: minutesAgo(2 * DAY_MINUTES),
})

export const actionComponent = sampleMockup(ACTION_ID, {
    kind: "component",
    name: "Queued action",
    content: screen(actionNodes),
    source_path: "app/components/QueuedAction.tsx",
    plan: null,
})

/** It was approved, and somebody edited it later. */
export const changedMockup: Mockup = {
    ...bannerMockup,
    mockup_id: "mockup-changed",
    key: "MCK-6",
    name: "Photo of the parcel",
    plan: { plan_id: createdPlan.plan_id, title: createdPlan.title },
    is_changed_since_approval: true,
    approved_version: 1,
}

const templateContent = (index: number) =>
    screen((MOCKUP_TEMPLATES[1 + (index % (MOCKUP_TEMPLATES.length - 1))] ?? MOCKUP_TEMPLATES[0])?.nodes ?? [])

export const sampleMockups: Mockup[] = [
    bannerMockup,
    queueMockup,
    queueVariant,
    dispatcherMockup,
    htmlMockup,
    changedMockup,
    sampleMockup("mockup-refund", {
        key: "MCK-7",
        name: "Refund a payment",
        device: "tablet",
        plan: null,
        project: payments ?? null,
        content: templateContent(2),
        updated_at: minutesAgo(5 * DAY_MINUTES),
    }),
    sampleMockup("mockup-token", {
        key: "MCK-8",
        name: "Create an access token with the scopes that a delivery partner needs and an end date nobody forgets",
        device: "desktop",
        plan: null,
        project: api ?? null,
        content: templateContent(4),
        updated_at: minutesAgo(8 * DAY_MINUTES),
    }),
    actionComponent,
]

export const manyMockups: Mockup[] = Array.from({ length: MANY_MOCKUPS }, (_, index) =>
    sampleMockup(`mockup-many-${index}`, {
        key: `MCK-${FIRST_MANY_NUMBER + index}`,
        name: `${MOCKUP_TEMPLATES[1 + (index % (MOCKUP_TEMPLATES.length - 1))]?.label} of shift ${index}`,
        device: DEVICES[index % DEVICES.length],
        content: templateContent(index),
        plan: null,
        updated_at: minutesAgo(index * HOUR_MINUTES),
    }),
)

const version = (number: number, minutes: number, content: ScreenContent, rest: Partial<MockupVersion>) => ({
    number,
    content,
    prompt: null,
    author: me,
    created_at: minutesAgo(minutes),
    approved_at: null,
    ...rest,
})

export const sampleVersions: Record<string, MockupVersion[]> = {
    [bannerMockup.mockup_id]: [
        version(1, DAY_MINUTES, screen(bannerNodes("No connection.")), { prompt: "Design the offline banner" }),
        version(2, 3 * HOUR_MINUTES, bannerMockup.content, {
            prompt: "Say that nothing is lost",
            approved_at: minutesAgo(2 * HOUR_MINUTES),
        }),
    ],
    [queueMockup.mockup_id]: [
        version(1, 2 * DAY_MINUTES, screen(queueNodes(null, [])), { prompt: "Design the list of queued actions" }),
        version(2, DAY_MINUTES, screen(queueNodes(null, [retryButton])), {
            prompt: "Add a button to try again, and keep it at the bottom where a thumb reaches it",
            author: grace,
        }),
        version(3, 20, queueMockup.content, {}),
    ],
    [changedMockup.mockup_id]: [
        version(1, DAY_MINUTES, screen(bannerNodes("No connection.")), { approved_at: minutesAgo(DAY_MINUTES) }),
    ],
}
