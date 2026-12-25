import { samplePictures } from "./overview-pictures"

const HOUR_MS = 3_600_000

export type OverviewProject = { key: string; name: string }

type ActionBase = { action_id: string; project_key: string; title: string; note: string; goal_id?: string }

export type OverviewAction =
    | (ActionBase & { kind: "blocker"; button: string; href: string })
    | (ActionBase & { kind: "question"; choices: string[] })
    | (ActionBase & { kind: "approval"; pull_request?: number })

export type OverviewNotification = {
    notification_id: string
    project_key: string
    text: string
    at: string
    is_new: boolean
}

export type OverviewGoal = { goal_id: string; project_key: string; name: string; progress: number; state: string }

export type OverviewPullRequest = {
    pull_request_id: string
    project_key: string
    name: string
    number: number
    state: string
}

export type OverviewRelease = {
    release_id: string
    project_key: string
    name: string
    date: string
    state: string
    goal_ids: string[]
}

export type OverviewPicture = { picture_id: string; project_key: string; caption: string; url: string }

export type OverviewChart = {
    chart_id: string
    project_key: string
    title: string
    bars: { label: string; value: number }[]
}

export type OverviewFacts = {
    projects: OverviewProject[]
    actions: OverviewAction[]
    notifications: OverviewNotification[]
    goals: OverviewGoal[]
    pull_requests: OverviewPullRequest[]
    releases: OverviewRelease[]
    pictures: OverviewPicture[]
    charts: OverviewChart[]
}

type ListBlock<T extends string> = { type: T; heading?: string; ids: string[]; aside?: boolean }
type OneBlock<T extends string> = { type: T; heading?: string; id: string; aside?: boolean }

export type OverviewBlock =
    | { type: "text"; project_key: string; text: string; aside?: boolean }
    | ListBlock<"actions">
    | ListBlock<"notifications">
    | ListBlock<"goals">
    | ListBlock<"pull_requests">
    | ListBlock<"pictures">
    | OneBlock<"release">
    | OneBlock<"chart">

export type OverviewPageData = {
    title: string
    written_at: string
    blocks: OverviewBlock[]
}

export type Overview = { facts: OverviewFacts; page: OverviewPageData }

export type OverviewResult = { status: "loading" } | { status: "failed" } | { status: "ready"; overview: Overview }

export type Day = "normal" | "release" | "quiet"

export const WAITING = "Waiting for you"

const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR_MS).toISOString()

const PROJECTS: OverviewProject[] = [
    { key: "DEN", name: "Denrei" },
    { key: "SHOP", name: "Shop" },
    { key: "WEB", name: "Website" },
]

const PAY_GITHUB: OverviewAction = {
    action_id: "pay-github",
    kind: "blocker",
    project_key: "DEN",
    title: "Pay the GitHub bill",
    note: "No new work can be tested until then",
    button: "Open billing",
    href: "https://github.com/settings/billing",
}

const NORMAL_ACTIONS: OverviewAction[] = [
    PAY_GITHUB,
    {
        action_id: "guest-card",
        kind: "question",
        project_key: "SHOP",
        title: "Should guests be able to save their card for next time?",
        note: "Claude asks",
        choices: ["Yes", "No, members only", "You decide"],
        goal_id: "guest-checkout",
    },
    {
        action_id: "tested-by-hand",
        kind: "question",
        project_key: "DEN",
        title: "Part of the scheduled agents was tested by hand, not by automatic tests. Is that enough?",
        note: "An agent asks",
        choices: ["Yes, accept it", "No, add tests"],
        goal_id: "scheduled-agents",
    },
    {
        action_id: "approve-app",
        kind: "approval",
        project_key: "DEN",
        title: "Installable app",
        note: "Finished",
        pull_request: 91,
        goal_id: "installable-app",
    },
    {
        action_id: "approve-chat",
        kind: "approval",
        project_key: "DEN",
        title: "Assistant chat",
        note: "Finished",
        pull_request: 87,
        goal_id: "assistant-chat",
    },
    {
        action_id: "approve-tools",
        kind: "approval",
        project_key: "DEN",
        title: "Agents connected to outside tools",
        note: "Finished",
    },
    {
        action_id: "approve-pictures",
        kind: "approval",
        project_key: "DEN",
        title: "Agents must show pictures of visual changes",
        note: "Two new rules",
    },
]

const RELEASE_ACTIONS: OverviewAction[] = [
    {
        action_id: "release-to-whom",
        kind: "question",
        project_key: "SHOP",
        title: "Shop 3.2 is ready. Release it to everyone now, or to one in ten people first?",
        note: "Claude asks",
        choices: ["Everyone now", "One in ten first"],
        goal_id: "order-screen",
    },
    {
        action_id: "approve-notes",
        kind: "approval",
        project_key: "SHOP",
        title: "What's new in Shop 3.2",
        note: "Text for the App Store",
        pull_request: 104,
    },
    PAY_GITHUB,
]

const NOTIFICATIONS: OverviewNotification[] = [
    { notification_id: "n7", project_key: "SHOP", text: "Shop 3.2 passed every test", at: hoursAgo(0.5), is_new: true },
    {
        notification_id: "n1",
        project_key: "SHOP",
        text: "App Store approved version 3.2",
        at: hoursAgo(1),
        is_new: true,
    },
    {
        notification_id: "n2",
        project_key: "DEN",
        text: "Agents can now attach files to an issue",
        at: hoursAgo(6),
        is_new: true,
    },
    {
        notification_id: "n3",
        project_key: "DEN",
        text: "Issues close by themselves again when their work is merged",
        at: hoursAgo(13),
        is_new: true,
    },
    { notification_id: "n4", project_key: "WEB", text: "Website 2.0 went live", at: hoursAgo(20), is_new: false },
    {
        notification_id: "n5",
        project_key: "DEN",
        text: "Releases and apps have their own screens",
        at: hoursAgo(26),
        is_new: false,
    },
    { notification_id: "n6", project_key: "SHOP", text: "Faster search is finished", at: hoursAgo(30), is_new: false },
]

const GOALS: OverviewGoal[] = [
    { goal_id: "installable-app", project_key: "DEN", name: "Installable app", progress: 1, state: WAITING },
    { goal_id: "assistant-chat", project_key: "DEN", name: "Assistant chat", progress: 1, state: WAITING },
    { goal_id: "scheduled-agents", project_key: "DEN", name: "Scheduled agents", progress: 0.71, state: WAITING },
    { goal_id: "phone-version", project_key: "DEN", name: "Phone version", progress: 0, state: "Being built" },
    { goal_id: "releases", project_key: "DEN", name: "Releases", progress: 0.87, state: "Almost done" },
    { goal_id: "github", project_key: "DEN", name: "GitHub connection", progress: 0.86, state: "Almost done" },
    { goal_id: "guest-checkout", project_key: "SHOP", name: "Guest checkout", progress: 0.6, state: WAITING },
    { goal_id: "shop-3-2", project_key: "SHOP", name: "Version 3.2", progress: 0.9, state: "Ships January 8" },
    { goal_id: "faster-search", project_key: "SHOP", name: "Faster search", progress: 1, state: "Done" },
    { goal_id: "order-screen", project_key: "SHOP", name: "New order screen", progress: 1, state: "Done" },
    { goal_id: "web-2-0", project_key: "WEB", name: "Version 2.0", progress: 1, state: "Released" },
]

const NORMAL_FACTS: OverviewFacts = {
    projects: PROJECTS,
    actions: NORMAL_ACTIONS,
    notifications: NOTIFICATIONS,
    goals: GOALS,
    pull_requests: [
        { pull_request_id: "pr-104", project_key: "SHOP", name: "What's new in Shop 3.2", number: 104, state: WAITING },
        {
            pull_request_id: "pr-103",
            project_key: "SHOP",
            name: "New order screen",
            number: 103,
            state: "Merged today",
        },
        {
            pull_request_id: "pr-101",
            project_key: "SHOP",
            name: "Guest checkout",
            number: 101,
            state: "Merged yesterday",
        },
        { pull_request_id: "pr-98", project_key: "SHOP", name: "Faster search", number: 98, state: "Merged on Monday" },
    ],
    releases: [
        {
            release_id: "shop-3-2",
            project_key: "SHOP",
            name: "Shop 3.2",
            date: new Date().toISOString(),
            state: "Goes out today",
            goal_ids: ["guest-checkout", "faster-search", "order-screen"],
        },
    ],
    pictures: samplePictures,
    charts: [
        {
            chart_id: "before-release",
            project_key: "SHOP",
            title: "More work was finished each day as the release came closer",
            bars: [
                { label: "Mon", value: 3 },
                { label: "Tue", value: 5 },
                { label: "Wed", value: 6 },
                { label: "Thu", value: 8 },
                { label: "Fri", value: 11 },
            ],
        },
        {
            chart_id: "week",
            project_key: "DEN",
            title: "Most work was finished early in the week",
            bars: [
                { label: "Mon", value: 9 },
                { label: "Tue", value: 7 },
                { label: "Wed", value: 4 },
                { label: "Thu", value: 2 },
                { label: "Fri", value: 1 },
                { label: "Sat", value: 0 },
                { label: "Sun", value: 0 },
            ],
        },
    ],
}

const FACTS: Record<Day, OverviewFacts> = {
    normal: NORMAL_FACTS,
    release: {
        ...NORMAL_FACTS,
        actions: RELEASE_ACTIONS,
        goals: GOALS.map((goal) =>
            goal.goal_id === "guest-checkout" ? { ...goal, progress: 1, state: "Done" } : goal,
        ),
    },
    quiet: { ...NORMAL_FACTS, actions: [] },
}

const PAGES: Record<Day, OverviewPageData> = {
    normal: {
        title: "Two parts of Denrei are ready for you, and Apple approved Shop 3.2.",
        written_at: hoursAgo(2),
        blocks: [
            {
                type: "text",
                project_key: "DEN",
                text: "The [installable app](goal:installable-app) and the [assistant chat](goal:assistant-chat) are finished and tested, so they wait only for you. The [phone version](goal:phone-version) is still being worked on tonight. Agents that repair their own failed tests are being tried out.",
            },
            {
                type: "text",
                project_key: "DEN",
                text: "One thing holds everything back: GitHub has stopped testing new work because a payment failed.",
            },
            {
                type: "text",
                project_key: "SHOP",
                text: "Apple approved [version 3.2](goal:shop-3-2), so Shop can ship on January 8 as planned. Guest checkout has stopped until you answer one question.",
            },
            {
                type: "text",
                project_key: "WEB",
                text: "[Version 2.0](goal:web-2-0) went live yesterday. Nothing else is planned yet.",
            },
            { type: "actions", ids: NORMAL_ACTIONS.map(({ action_id }) => action_id) },
            { type: "notifications", ids: ["n1", "n2", "n3", "n4", "n5", "n6"] },
            {
                type: "goals",
                aside: true,
                ids: [
                    "installable-app",
                    "assistant-chat",
                    "scheduled-agents",
                    "phone-version",
                    "releases",
                    "github",
                    "guest-checkout",
                    "shop-3-2",
                    "web-2-0",
                ],
            },
        ],
    },
    release: {
        title: "Shop 3.2 goes out today. One question decides who gets it first.",
        written_at: hoursAgo(1),
        blocks: [
            {
                type: "text",
                project_key: "SHOP",
                text: "Every part of Shop 3.2 is finished and tested. [Guest checkout](goal:guest-checkout), [faster search](goal:faster-search) and the [new order screen](goal:order-screen) go out together today.",
            },
            {
                type: "text",
                project_key: "SHOP",
                text: "The team finished more work each day this week, so nothing was left for the last day.",
            },
            { type: "release", id: "shop-3-2", heading: "Going out today" },
            { type: "pictures", heading: "The new screens", ids: ["order-screen", "guest-checkout", "search"] },
            { type: "chart", id: "before-release", heading: "This week" },
            { type: "pull_requests", heading: "What goes in", ids: ["pr-104", "pr-103", "pr-101", "pr-98"] },
            { type: "notifications", ids: ["n7", "n1", "n6"], aside: true },
            { type: "actions", ids: ["release-to-whom", "approve-notes"] },
        ],
    },
    quiet: {
        title: "A calm day. Everything runs as planned.",
        written_at: hoursAgo(3),
        blocks: [
            {
                type: "text",
                project_key: "DEN",
                text: "Agents finished most of the [releases](goal:releases) screens early in the week. Nothing new started since.",
            },
            {
                type: "text",
                project_key: "SHOP",
                text: "[Version 3.2](goal:shop-3-2) is ready and waits for its date.",
            },
            { type: "notifications", ids: ["n2", "n4", "n6"] },
            { type: "chart", id: "week", heading: "This week" },
        ],
    },
}

const PROJECT_TITLES: Record<Day, Record<string, string>> = {
    normal: {
        DEN: "Two parts of Denrei are ready for you, but a failed payment stops all testing.",
        SHOP: "Apple approved version 3.2. One question holds up guest checkout.",
        WEB: "Website 2.0 is live, and nothing waits for you.",
    },
    release: {
        DEN: "A failed payment still stops all testing in Denrei.",
        SHOP: "Shop 3.2 goes out today. One question decides who gets it first.",
        WEB: "Nothing changed on the website today.",
    },
    quiet: {
        DEN: "A calm week in Denrei. The releases screens are almost done.",
        SHOP: "Shop 3.2 ships on January 8 as planned.",
        WEB: "Nothing changed on the website.",
    },
}

const SAMPLE_PROJECT_KEYS = ["DEN", "SHOP", "WEB"]

export function sampleOverview(day: Day = "normal", project_key?: string): Overview {
    const facts = FACTS[day]
    const page = PAGES[day]
    if (!project_key) return { facts, page }

    const key = SAMPLE_PROJECT_KEYS.includes(project_key) ? project_key : "SHOP"
    const isOwn = (item: { project_key: string }) => item.project_key === key
    const own: OverviewFacts = {
        projects: facts.projects.filter((project) => project.key === key),
        actions: facts.actions.filter(isOwn),
        notifications: facts.notifications.filter(isOwn),
        goals: facts.goals.filter(isOwn),
        pull_requests: facts.pull_requests.filter(isOwn),
        releases: facts.releases.filter(isOwn),
        pictures: facts.pictures.filter(isOwn),
        charts: facts.charts.filter(isOwn),
    }
    const ownIds = new Set([
        ...own.actions.map((item) => item.action_id),
        ...own.notifications.map((item) => item.notification_id),
        ...own.goals.map((item) => item.goal_id),
        ...own.pull_requests.map((item) => item.pull_request_id),
        ...own.releases.map((item) => item.release_id),
        ...own.pictures.map((item) => item.picture_id),
        ...own.charts.map((item) => item.chart_id),
    ])
    const blocks = page.blocks.flatMap((block): OverviewBlock[] => {
        if (block.type === "text") return isOwn(block) ? [block] : []
        if ("id" in block) return ownIds.has(block.id) ? [block] : []
        const ids = block.ids.filter((id) => ownIds.has(id))
        return ids.length > 0 ? [{ ...block, ids }] : []
    })

    return { facts: own, page: { ...page, title: PROJECT_TITLES[day][key] ?? page.title, blocks } }
}

export function useOverview(day: Day, project_key?: string): OverviewResult {
    return { status: "ready", overview: sampleOverview(day, project_key) }
}
