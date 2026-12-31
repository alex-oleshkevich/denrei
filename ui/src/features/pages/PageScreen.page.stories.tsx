import type { RouterHistory } from "@tanstack/react-router"
import { delay, HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import { assistantStore, CLOSED_ASSISTANT, chatKeyOf } from "@/features/assistant"
import { Route } from "@/routes/$workspace/pages.$page_ref"
import { sampleProjects, sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { PageScreen } from "./PageScreen"
import { LONG_PAGE_TITLE, samplePage, samplePageDetail, sampleTreePages } from "./pages-sample"

const page = samplePageDetail()
const blank = samplePageDetail({ title: "Untitled", icon: null, body: "", discardable: true })
const trashed = samplePageDetail({ deleted_at: "2026-12-05T09:00:00Z" })
const onPatch = fn()
const onSaved = fn()
const onDiscard = fn()
const onCreate = fn()
const onFavorite = fn()
const onNavigateCheck = fn()
const history: { current?: RouterHistory } = {}

const pageAt = (ref: string) => () => (
    <AppAt to={Route.to} params={{ workspace: "acme", page_ref: ref }} historyRef={history} user={sampleUser} />
)
const getPage = (detail = page) => http.get("/api/workspaces/acme/pages/:pageId", () => HttpResponse.json(detail))

const meta = preview.meta({
    title: "Pages/Pages/Page",
    component: PageScreen,
    parameters: screen,
})

export const Default = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage()),
})

export const NotFoundWithoutRequest = meta.story({
    render: pageAt("release-checklist"),
    beforeEach: ({ msw }) => {
        onNavigateCheck.mockClear()
        msw.use(
            http.get("/api/workspaces/acme/pages/:pageId", () => {
                onNavigateCheck()
                return HttpResponse.json(page)
            }),
        )
    },
})

const LINKED_ID = "01900000-0000-7000-8000-000000000099"
const linked = samplePageDetail({ page_id: LINKED_ID, title: "Runbook", body: "" })
const linksToRunbook = samplePageDetail({ body: `see [[page:${LINKED_ID}]] here` })

export const LinkedPageChip = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) =>
        msw.use(
            http.get("/api/workspaces/acme/pages/:pageId", () => HttpResponse.json(linksToRunbook)),
            http.get("/api/workspaces/acme/link-targets", () =>
                HttpResponse.json([{ id: LINKED_ID, kind: "page", title: linked.title, home: "wiki", state: "live" }]),
            ),
        ),
})

export const MissingLinkedPageChip = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) =>
        msw.use(
            http.get("/api/workspaces/acme/pages/:pageId", () => HttpResponse.json(linksToRunbook)),
            http.get("/api/workspaces/acme/link-targets", () => HttpResponse.json([])),
        ),
})

export const MissingPage = meta.story({
    render: pageAt(page.page_id),
    beforeEach: ({ msw }) =>
        msw.use(
            http.get("/api/workspaces/acme/pages/:pageId", () =>
                HttpResponse.json({ message: "Not found" }, { status: 404 }),
            ),
        ),
})

export const Trashed = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage(trashed)),
})

export const OldSlugIsReplaced = meta.story({
    render: pageAt(`old-name-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage()),
})

export const RenameKeepsTheScreen = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => {
        onPatch.mockClear()
        msw.use(
            getPage(),
            http.patch("/api/workspaces/acme/pages/:pageId", async ({ request }) => {
                const change = (await request.json()) as object
                onPatch(change)
                return HttpResponse.json({ ...page, ...change })
            }),
            http.post("/api/workspaces/acme/pages/:pageId/discard", () => {
                onDiscard()
                return new HttpResponse(null, { status: 204 })
            }),
        )
        onDiscard.mockClear()
    },
})

const fullWidthPage = samplePageDetail({ full_width: true })

export const FullWidthSwitchSaves = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => {
        onPatch.mockClear()
        msw.use(
            getPage(),
            http.patch("/api/workspaces/acme/pages/:pageId", async ({ request }) => {
                const change = (await request.json()) as object
                onPatch(change)
                return HttpResponse.json({ ...page, ...change })
            }),
        )
    },
})

export const FullWidthFailureRollsBack = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) =>
        msw.use(
            getPage(),
            http.patch("/api/workspaces/acme/pages/:pageId", () =>
                HttpResponse.json({ message: "Could not save" }, { status: 500 }),
            ),
        ),
})

export const FullWidth = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage(fullWidthPage)),
})

export const FullWidthMobile = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage(fullWidthPage)),
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const BlankPageIsDiscardedOnLeave = meta.story({
    render: pageAt(`untitled-${blank.page_id}`),
    beforeEach: ({ msw }) => {
        onDiscard.mockClear()
        msw.use(
            getPage(blank),
            http.post("/api/workspaces/acme/pages/:pageId/discard", () => {
                onDiscard()
                return new HttpResponse(null, { status: 204 })
            }),
        )
    },
})

export const F2FocusesTheTitle = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage()),
})

export const NCreatesAPage = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => {
        onCreate.mockClear()
        msw.use(
            getPage(),
            http.post("/api/workspaces/acme/pages", () => {
                onCreate()
                return HttpResponse.json(blank)
            }),
        )
    },
})

export const CopyLinkFromTheCommandMenu = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage()),
})

const copy = samplePageDetail({
    page_id: "01900000-0000-7000-8000-000000000098",
    title: "Release checklist (copy)",
})

export const DuplicateFromTheMenu = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) =>
        msw.use(
            http.get("/api/workspaces/acme/pages/:pageId", ({ params }) =>
                HttpResponse.json(params.pageId === copy.page_id ? copy : page),
            ),
            http.post(`/api/workspaces/acme/pages/${page.page_id}/duplicate`, async () => {
                await delay(300)
                return HttpResponse.json(copy, { status: 201 })
            }),
        ),
})

export const DuplicateFromTheCommandMenu = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) =>
        msw.use(
            getPage(),
            http.post(`/api/workspaces/acme/pages/${page.page_id}/duplicate`, () =>
                HttpResponse.json(copy, { status: 201 }),
            ),
        ),
})

export const NoDuplicateCommandOnATrashedPage = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage(trashed)),
})

export const DuplicateFails = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) =>
        msw.use(
            getPage(),
            http.post(`/api/workspaces/acme/pages/${page.page_id}/duplicate`, () =>
                HttpResponse.json({ message: "This page is in the trash." }, { status: 422 }),
            ),
        ),
})

export const StarMarksFavorite = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => {
        onFavorite.mockClear()
        msw.use(
            getPage(),
            http.put("/api/workspaces/acme/pages/:pageId/favorite", () => {
                onFavorite()
                return new HttpResponse(null, { status: 204 })
            }),
        )
    },
})

export const CopyLinkToastSaysPageLink = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage()),
})

export const CommandMenuPageGroupFirst = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage()),
})

export const FavoriteFromTheCommandMenu = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => {
        onFavorite.mockClear()
        msw.use(
            getPage(),
            http.put("/api/workspaces/acme/pages/:pageId/favorite", () => {
                onFavorite()
                return new HttpResponse(null, { status: 204 })
            }),
        )
    },
})

export const FullWidthFromCommandMenu = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => {
        onPatch.mockClear()
        msw.use(
            getPage(),
            http.patch("/api/workspaces/acme/pages/:pageId", async ({ request }) => {
                const change = (await request.json()) as object
                onPatch(change)
                return HttpResponse.json({ ...page, ...change })
            }),
        )
    },
})

export const RenameFromMenuFocusesTitle = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage()),
})

const [handbook, , sso, , runbook] = sampleTreePages as [
    (typeof sampleTreePages)[number],
    (typeof sampleTreePages)[number],
    (typeof sampleTreePages)[number],
    (typeof sampleTreePages)[number],
    (typeof sampleTreePages)[number],
]
const crumb = ({ page_id, title, icon }: (typeof sampleTreePages)[number]) => ({ page_id, title, icon })
const nested = samplePageDetail({
    ...sso,
    ancestors: [crumb(handbook)],
    children: [crumb(runbook)],
})

export const WithSubpages = meta.story({
    render: pageAt(`sso-rollout-${nested.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage(nested)),
})

export const AddSubpageOpensIt = meta.story({
    render: pageAt(`sso-rollout-${nested.page_id}`),
    beforeEach: ({ msw }) => {
        onCreate.mockClear()
        msw.use(
            getPage(nested),
            http.post("/api/workspaces/acme/pages", async ({ request }) => {
                onCreate(await request.json())
                return HttpResponse.json(blank)
            }),
        )
    },
})

const PATCH_DELAY_MS = 400

const slowTitleSave = http.patch("/api/workspaces/acme/pages/:pageId", async ({ request }) => {
    const change = (await request.json()) as object
    onPatch(change)
    await delay(PATCH_DELAY_MS)
    onSaved()
    return HttpResponse.json({ ...blank, ...change })
})
const recordDiscard = http.post("/api/workspaces/acme/pages/:pageId/discard", () => {
    onDiscard()
    return new HttpResponse(null, { status: 204 })
})

export const TitleTypedBeforeLeavingIsKept = meta.story({
    render: pageAt(`untitled-${blank.page_id}`),
    beforeEach: ({ msw }) => {
        onPatch.mockClear()
        onSaved.mockClear()
        onDiscard.mockClear()
        msw.use(getPage(blank), slowTitleSave, recordDiscard)
    },
})

export const TitleTypedWhileTheSubpageOpensIsKept = meta.story({
    render: pageAt(`sso-rollout-${nested.page_id}`),
    beforeEach: ({ msw }) => {
        onPatch.mockClear()
        onSaved.mockClear()
        onDiscard.mockClear()
        msw.use(
            http.get("/api/workspaces/acme/pages/:pageId", ({ params }) =>
                HttpResponse.json(params.pageId === nested.page_id ? nested : blank),
            ),
            http.post("/api/workspaces/acme/pages", () => HttpResponse.json(blank)),
            slowTitleSave,
            recordDiscard,
        )
    },
})

const STALE_REFETCH_MS = 1500

export const RenamedSubpageNeverShowsUntitled = meta.story({
    render: pageAt(`sso-rollout-${nested.page_id}`),
    beforeEach: ({ msw }) => {
        onPatch.mockClear()
        let isTitled = false
        const subpage = { ...blank, parent_id: nested.page_id }
        msw.use(
            http.get("/api/workspaces/acme/pages/:pageId", async ({ params }) => {
                if (params.pageId === blank.page_id) return HttpResponse.json(subpage)
                if (isTitled) await delay(STALE_REFETCH_MS)
                const title = isTitled ? "Plan" : "Untitled"
                return HttpResponse.json({ ...nested, children: [crumb({ ...subpage, title })] })
            }),
            http.post("/api/workspaces/acme/pages", () => HttpResponse.json(subpage)),
            http.patch("/api/workspaces/acme/pages/:pageId", async ({ request }) => {
                isTitled = true
                const change = (await request.json()) as object
                onPatch(change)
                return HttpResponse.json({ ...subpage, ...change })
            }),
        )
    },
})

export const MoveUnderAPage = meta.story({
    render: pageAt(`sso-rollout-${nested.page_id}`),
    beforeEach: ({ msw }) => {
        onPatch.mockClear()
        msw.use(
            getPage(nested),
            http.get("/api/workspaces/acme/pages", () => HttpResponse.json(sampleTreePages)),
            http.patch("/api/workspaces/acme/pages/:pageId", async ({ request }) => {
                onPatch(await request.json())
                return HttpResponse.json(nested)
            }),
        )
    },
})

export const MoveToFromCommandMenu = meta.story({
    render: pageAt(`sso-rollout-${nested.page_id}`),
    beforeEach: ({ msw }) =>
        msw.use(
            getPage(nested),
            http.get("/api/workspaces/acme/pages", () => HttpResponse.json(sampleTreePages)),
        ),
})

export const WithSubpagesDark = meta.story({
    render: pageAt(`sso-rollout-${nested.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage(nested)),
    globals: { theme: "dark" },
})

export const WithSubpagesMobile = meta.story({
    render: pageAt(`sso-rollout-${nested.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage(nested)),
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

const MOBILE = { value: "mobile1", isRotated: false }
const mobile = sampleProjects[1]
const deep = [
    samplePage(31, { title: "Mobile handbook", icon: "🚂" }),
    samplePage(32, { title: "Operations", parent_id: samplePage(31).page_id }),
    samplePage(33, { title: "Releases", icon: "📦", parent_id: samplePage(32).page_id }),
    samplePage(34, { title: "Store review", parent_id: samplePage(33).page_id }),
]
const inMobile = { project_id: mobile?.project_id ?? null, home: mobile?.key ?? "MOB" }
const depthFour = samplePageDetail({
    ...samplePage(35, { title: "Rollback steps", icon: "⏪", parent_id: samplePage(34).page_id }),
    ...inMobile,
    ancestors: deep.map(crumb),
})
const longTitle = samplePageDetail({
    ...inMobile,
    title: LONG_PAGE_TITLE,
    ancestors: [crumb(deep[0] as (typeof deep)[number])],
})
const crumbsFor = (detail: typeof depthFour) => () => (
    <AppAt
        to={Route.to}
        params={{ workspace: "acme", page_ref: `p-${detail.page_id}` }}
        historyRef={history}
        user={sampleUser}
    />
)
const treeHandlers = (detail: typeof depthFour) => [
    getPage(detail),
    http.get("/api/workspaces/acme/pages", () => HttpResponse.json([...deep, detail])),
]

export const TopLevelCrumbs = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage()),
})

export const DepthOneCrumbs = meta.story({
    render: pageAt(`sso-rollout-${nested.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage(nested)),
})

export const DepthFourCrumbs = meta.story({
    render: crumbsFor(depthFour),
    beforeEach: ({ msw }) => msw.use(...treeHandlers(depthFour)),
})

export const DepthFourCrumbsMobile = meta.story({
    render: crumbsFor(depthFour),
    beforeEach: ({ msw }) => msw.use(...treeHandlers(depthFour)),
    globals: { viewport: MOBILE },
})

export const DepthFourCrumbsDark = meta.story({
    render: crumbsFor(depthFour),
    beforeEach: ({ msw }) => msw.use(...treeHandlers(depthFour)),
    globals: { theme: "dark" },
})

export const LongTitleCrumbs = meta.story({
    render: crumbsFor(longTitle),
    beforeEach: ({ msw }) => msw.use(...treeHandlers(longTitle)),
})

export const LongTitleCrumbsMobile = meta.story({
    render: crumbsFor(longTitle),
    beforeEach: ({ msw }) => msw.use(...treeHandlers(longTitle)),
    globals: { viewport: MOBILE },
})

export const CrumbMenuNavigates = meta.story({
    render: pageAt(`sso-rollout-${nested.page_id}`),
    beforeEach: ({ msw }) =>
        msw.use(
            getPage(nested),
            http.get("/api/workspaces/acme/pages", () => HttpResponse.json(sampleTreePages)),
        ),
})

export const CrumbMenuOpenDark = meta.story({
    render: pageAt(`sso-rollout-${nested.page_id}`),
    beforeEach: ({ msw }) =>
        msw.use(
            getPage(nested),
            http.get("/api/workspaces/acme/pages", () => HttpResponse.json(sampleTreePages)),
        ),
    globals: { theme: "dark" },
})

const threeSubpages = samplePageDetail({
    ...nested,
    children: [
        crumb(runbook),
        crumb(sampleTreePages[1] as (typeof sampleTreePages)[number]),
        crumb(deep[1] as (typeof deep)[number]),
    ],
})

export const ThreeSubpages = meta.story({
    render: pageAt(`sso-rollout-${threeSubpages.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage(threeSubpages)),
})

export const ThreeSubpagesDark = meta.story({
    render: pageAt(`sso-rollout-${threeSubpages.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage(threeSubpages)),
    globals: { theme: "dark" },
})

export const RenameRollsBackWhenOffline = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) =>
        msw.use(
            getPage(),
            http.patch("/api/workspaces/acme/pages/:pageId", () => HttpResponse.error()),
        ),
})

export const LongUnbrokenTitleMobile = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage()),
    globals: { viewport: MOBILE },
})

export const PropertiesBelowBodyOnPhone = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage()),
    globals: { viewport: MOBILE },
})

const outlined = samplePageDetail({
    body: ["Before the freeze", "Cut the release branch", "Ship it"]
        .map((title) => `## ${title}\n\n${"Each step keeps the release moving.\n\n".repeat(20)}`)
        .join(""),
})

export const OutlineBesideTheProperties = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage(outlined)),
})

const SESSION_ID = "01900000-0000-7000-8000-0000000000a1"
const assistant = { user_id: "01900000-0000-7000-8000-0000000000a2", name: "Assistant" }
const assistantChoices = [{ ...assistant, is_assistant: true, runner: null }]
const chat = {
    session_id: SESSION_ID,
    title: "Make this shorter and clearer",
    status: "idle",
    is_assistant: true,
    agent: assistant,
    runner: null,
    project: null,
    issue: null,
    started_by: { user_id: sampleUser.user_id, name: sampleUser.name },
    loop_id: null,
    model: null,
    effort: null,
    context: null,
    tokens: null,
    cost_usd: null,
    started_at: "2026-12-12T09:00:00Z",
    last_activity_at: "2026-12-12T09:01:00Z",
    working_ms: 0,
    quotas: null,
    steps: [],
    commands: [],
    has_earlier: false,
    entries: [
        {
            kind: "prompt",
            entry_id: "01900000-0000-7000-8000-0000000000a3",
            author: { user_id: sampleUser.user_id, name: sampleUser.name },
            text: "Make this shorter and clearer. Fix the last step too.",
            attachments: [],
            is_queued: false,
            queue_position: 0,
            steer: null,
            at: "2026-12-12T09:00:00Z",
            sent_at: "2026-12-12T09:00:00Z",
        },
        {
            kind: "reply",
            entry_id: "01900000-0000-7000-8000-0000000000a4",
            text: "I made the merge rule two short sentences and said where to tell people.",
            at: "2026-12-12T09:01:00Z",
            sent_at: "2026-12-12T09:01:00Z",
        },
    ],
}

const openAssistant = (sessionId?: string) => {
    assistantStore.set({ isOpen: true, chats: { [chatKeyOf("acme", page.project_id ?? undefined)]: sessionId } })
    return () => assistantStore.set(CLOSED_ASSISTANT)
}
const agentChoices = (choices: readonly object[]) =>
    http.get("/api/workspaces/acme/agent-choices", () => HttpResponse.json(choices))
const session = http.get(`/api/workspaces/acme/sessions/${SESSION_ID}`, () => HttpResponse.json(chat))

export const AssistantNewChat = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => {
        msw.use(getPage(), agentChoices(assistantChoices))
        return openAssistant()
    },
})

export const AssistantChat = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => {
        msw.use(getPage(), agentChoices(assistantChoices), session)
        return openAssistant(SESSION_ID)
    },
})

export const AssistantChatDark = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => {
        msw.use(getPage(), agentChoices(assistantChoices), session)
        return openAssistant(SESSION_ID)
    },
    globals: { theme: "dark" },
})

export const AssistantChatMobile = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => {
        msw.use(getPage(), agentChoices(assistantChoices), session)
        return openAssistant(SESSION_ID)
    },
    globals: { viewport: MOBILE },
})

export const AssistantNotSetUpForAdmin = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => {
        msw.use(getPage(), agentChoices([]))
        return openAssistant()
    },
})

const memberUser = {
    ...sampleUser,
    workspaces: sampleUser.workspaces.map((membership) => ({ ...membership, role: "member" as const })),
}

export const AssistantNotSetUpForMember = meta.story({
    render: () => (
        <AppAt to={Route.to} params={{ workspace: "acme", page_ref: `p-${page.page_id}` }} user={memberUser} />
    ),
    beforeEach: ({ msw }) => {
        msw.use(getPage(), agentChoices([]))
        return openAssistant()
    },
})
