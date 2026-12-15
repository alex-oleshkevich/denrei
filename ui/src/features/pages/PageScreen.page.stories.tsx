import type { RouterHistory } from "@tanstack/react-router"
import { delay, HttpResponse, http } from "msw"
import { expect, fn, waitFor, within } from "storybook/test"
import { Route } from "@/routes/$workspace/pages.$page_ref"
import { sampleProjects, sampleUser } from "@/test/sample-data"
import { AppAt, expectCurrentCrumbVisible, screen, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { PageScreen } from "./PageScreen"
import { LONG_PAGE_TITLE, samplePage, samplePageDetail, sampleTreePages } from "./pages-sample"

const page = samplePageDetail()
const blank = samplePageDetail({ title: "Untitled", icon: null, body: "", version: 1, discardable: true })
const trashed = samplePageDetail({ deleted_at: "2026-12-05T09:00:00Z" })
const ERROR_WAIT_MS = 15000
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
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("textbox", { name: "Page title" })).toHaveValue(
            "Release checklist",
        )
        await expect(context.canvas.getByRole("navigation", { name: "Breadcrumb" })).toBeVisible()
    },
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
    play: async (context) => {
        await settled(context)
        await expect((await context.canvas.findAllByText("Page not found"))[0]).toBeVisible()
        await expect(onNavigateCheck).not.toHaveBeenCalled()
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
    play: async (context) => {
        await settled(context)
        const chip = await context.canvas.findByRole("link", { name: "Runbook" })
        await expect(chip).toHaveAttribute("href", `/acme/pages/runbook-${LINKED_ID}`)
    },
})

export const MissingLinkedPageChip = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) =>
        msw.use(
            http.get("/api/workspaces/acme/pages/:pageId", () => HttpResponse.json(linksToRunbook)),
            http.get("/api/workspaces/acme/link-targets", () => HttpResponse.json([])),
        ),
    play: async (context) => {
        await settled(context)
        await expect(
            await context.canvas.findByText("Unknown page", undefined, { timeout: ERROR_WAIT_MS }),
        ).toBeVisible()
    },
})

export const MissingPage = meta.story({
    render: pageAt(page.page_id),
    beforeEach: ({ msw }) =>
        msw.use(
            http.get("/api/workspaces/acme/pages/:pageId", () =>
                HttpResponse.json({ message: "Not found" }, { status: 404 }),
            ),
        ),
    play: async (context) => {
        await settled(context)
        await expect(
            (await context.canvas.findAllByText("Page not found", undefined, { timeout: ERROR_WAIT_MS }))[0],
        ).toBeVisible()
    },
})

export const Trashed = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage(trashed)),
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("This page is in the trash")).toBeVisible()
        await expect(context.canvas.getByRole("button", { name: "Restore" })).toBeVisible()
    },
})

export const OldSlugIsReplaced = meta.story({
    render: pageAt(`old-name-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage()),
    play: async (context) => {
        await settled(context)
        await waitFor(() =>
            expect(history.current?.location.href).toBe(`/acme/pages/release-checklist-${page.page_id}`),
        )
        await expect(history.current?.length).toBe(1)
    },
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
                return HttpResponse.json({ ...page, ...change, version: 4 })
            }),
            http.post("/api/workspaces/acme/pages/:pageId/discard", () => {
                onDiscard()
                return new HttpResponse(null, { status: 204 })
            }),
        )
        onDiscard.mockClear()
    },
    play: async (context) => {
        await settled(context)
        const title = await context.canvas.findByRole("textbox", { name: "Page title" })
        await context.userEvent.clear(title)
        await context.userEvent.type(title, "Launch plan")
        await context.userEvent.tab()
        await waitFor(() => expect(onPatch).toHaveBeenCalledWith({ title: "Launch plan" }))
        await waitFor(() =>
            expect(context.canvas.getByRole("textbox", { name: "Page title" })).toHaveValue("Launch plan"),
        )
        await waitFor(() => expect(history.current?.location.href).toBe(`/acme/pages/launch-plan-${page.page_id}`))
        await expect(history.current?.length).toBe(1)
        await expect(onDiscard).not.toHaveBeenCalled()
    },
})

const fullWidthPage = samplePageDetail({ full_width: true })

const expectArticleFillsContainer = async ({ canvasElement }: Parameters<typeof settled>[0]) => {
    const article = canvasElement.querySelector("article") as HTMLElement
    const container = article.parentElement as HTMLElement
    await expect(article.getBoundingClientRect().width).toBeCloseTo(container.clientWidth, 0)
    await expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth)
}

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
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Page actions" }))
        await context.userEvent.click(await within(document.body).findByRole("menuitem", { name: "Full width" }))
        await waitFor(() => expect(onPatch).toHaveBeenCalledWith({ full_width: true }))
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Page actions" }))
        await expect(await within(document.body).findByRole("menuitem", { name: "Full width" })).toBeVisible()
        await expectArticleFillsContainer(context)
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
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Page actions" }))
        await context.userEvent.click(await within(document.body).findByRole("menuitem", { name: "Full width" }))
        await expect(await within(document.body).findByText(/Could not/)).toBeVisible()
        const article = context.canvasElement.querySelector("article") as HTMLElement
        const container = article.parentElement as HTMLElement
        await waitFor(() => expect(article.getBoundingClientRect().width).toBeLessThan(container.clientWidth))
    },
})

export const FullWidth = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage(fullWidthPage)),
    play: async (context) => {
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Page title" })
        await expectArticleFillsContainer(context)
    },
})

export const FullWidthMobile = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage(fullWidthPage)),
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async (context) => {
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Page title" })
        await expectArticleFillsContainer(context)
    },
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
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("textbox", { name: "Page title" })).toHaveValue("Untitled")
        await expect(onDiscard).not.toHaveBeenCalled()
        const breadcrumb = within(context.canvas.getByRole("navigation", { name: "Breadcrumb" }))
        await context.userEvent.click(breadcrumb.getByRole("link", { name: "Wiki" }))
        await waitFor(() => expect(history.current?.location.href).toBe("/acme/wiki"))
        await waitFor(() => expect(onDiscard).toHaveBeenCalledTimes(1), { timeout: 5000 })
    },
})

export const F2FocusesTheTitle = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage()),
    play: async (context) => {
        await settled(context)
        const title = await context.canvas.findByRole("textbox", { name: "Page title" })
        await context.userEvent.keyboard("{F2}")
        await waitFor(() => expect(title).toHaveFocus())
        await expect((title as HTMLTextAreaElement).selectionEnd - (title as HTMLTextAreaElement).selectionStart).toBe(
            "Release checklist".length,
        )
    },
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
    play: async (context) => {
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Page title" })
        await context.userEvent.keyboard("n")
        await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1))
    },
})

export const CopyLinkFromTheCommandMenu = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage()),
    play: async (context) => {
        const writeText = fn(() => Promise.resolve())
        Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Page title" })
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.click(await within(document.body).findByText("Copy link"))
        await waitFor(() =>
            expect(writeText).toHaveBeenCalledWith(`${location.origin}/acme/pages/release-checklist-${page.page_id}`),
        )
    },
})

const copy = samplePageDetail({
    page_id: "01900000-0000-7000-8000-000000000098",
    title: "Release checklist (copy)",
    version: 1,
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
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Page actions" }))
        await context.userEvent.click(await within(document.body).findByRole("menuitem", { name: "Duplicate" }))
        await expect(await within(document.body).findByText("Page duplicated")).toBeVisible()
        await waitFor(() =>
            expect(history.current?.location.pathname).toBe(`/acme/pages/release-checklist-copy-${copy.page_id}`),
        )
        await expect(await context.canvas.findByRole("textbox", { name: "Page title" })).toHaveValue(
            "Release checklist (copy)",
        )
    },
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
    play: async (context) => {
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Page title" })
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.click(await within(document.body).findByText("Duplicate"))
        await expect(await within(document.body).findByText("Page duplicated")).toBeVisible()
    },
})

export const NoDuplicateCommandOnATrashedPage = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage(trashed)),
    play: async (context) => {
        await settled(context)
        await context.canvas.findByText("This page is in the trash")
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await expect(await within(document.body).findByText("Copy link")).toBeVisible()
        await expect(within(document.body).queryByText("Duplicate")).toBeNull()
    },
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
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Page actions" }))
        await context.userEvent.click(await within(document.body).findByRole("menuitem", { name: "Duplicate" }))
        await expect(await within(document.body).findByText("This page is in the trash.")).toBeVisible()
        await expect(context.canvas.getByRole("textbox", { name: "Page title" })).toHaveValue("Release checklist")
    },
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
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Favorite" }))
        await waitFor(() => expect(onFavorite).toHaveBeenCalledTimes(1))
    },
})

export const CopyLinkToastSaysPageLink = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage()),
    play: async (context) => {
        Object.defineProperty(navigator, "clipboard", {
            value: { writeText: () => Promise.resolve() },
            configurable: true,
        })
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Page title" })
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.click(await within(document.body).findByText("Copy link"))
        await expect(await within(document.body).findByText("Copied page link")).toBeVisible()
    },
})

export const CommandMenuPageGroupFirst = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage()),
    play: async (context) => {
        // GIVEN a live page
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Page title" })

        // WHEN the command menu opens
        await context.userEvent.keyboard("{Control>}k{/Control}")

        // THEN the first group is "Page" with the page commands in order
        await within(document.body).findByText("Copy link")
        await expect(document.querySelector("[cmdk-group-heading]")).toHaveTextContent("Page")
        const group = document.querySelector("[cmdk-group]") as HTMLElement
        await expect([...group.querySelectorAll("[cmdk-item]")].map((item) => item.textContent)).toEqual([
            expect.stringMatching(/^Rename/),
            "New subpage",
            "Duplicate",
            "Move to…",
            "Copy link",
            "Full width",
            "Favorite",
            "Move to trash",
        ])
    },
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
    play: async (context) => {
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Page title" })
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.click(await within(document.body).findByRole("option", { name: "Favorite" }))
        await waitFor(() => expect(onFavorite).toHaveBeenCalledTimes(1))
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
    play: async (context) => {
        // GIVEN a live page that is not full width
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Page title" })

        // WHEN Full width is chosen in the command menu
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.click(await within(document.body).findByText("Full width"))

        // THEN the page saves full_width: true
        await waitFor(() => expect(onPatch).toHaveBeenCalledWith({ full_width: true }))
    },
})

export const RenameFromMenuFocusesTitle = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage()),
    play: async (context) => {
        // GIVEN a live page
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Page title" })

        // WHEN Rename is chosen in the page actions menu
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Page actions" }))
        await context.userEvent.click(await within(document.body).findByRole("menuitem", { name: /^Rename/ }))

        // THEN the title field has focus after the menu closes
        await waitFor(() => expect(within(document.body).queryByRole("menu")).toBeNull())
        await waitFor(() => expect(context.canvas.getByRole("textbox", { name: "Page title" })).toHaveFocus())
    },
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
    play: async (context) => {
        await settled(context)
        const subpages = within(await context.canvas.findByRole("navigation", { name: "Subpages" }))
        await expect(subpages.getByRole("link", { name: /SSO runbook/ })).toBeVisible()
        await expect(subpages.getByRole("button", { name: "Add subpage" })).toBeVisible()
    },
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
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Add subpage" }))
        await waitFor(() =>
            expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ parent_id: nested.page_id })),
        )
    },
})

const PATCH_DELAY_MS = 400
const SAVE_WAIT_MS = 3000

const slowTitleSave = http.patch("/api/workspaces/acme/pages/:pageId", async ({ request }) => {
    const change = (await request.json()) as object
    onPatch(change)
    await delay(PATCH_DELAY_MS)
    onSaved()
    return HttpResponse.json({ ...blank, ...change, version: 2 })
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
    play: async (context) => {
        await settled(context)
        await context.userEvent.type(await context.canvas.findByRole("textbox", { name: "Page title" }), "Launch plan")
        history.current?.push("/acme/wiki")
        await waitFor(() => expect(onSaved).toHaveBeenCalled(), { timeout: SAVE_WAIT_MS })
        await expect(onPatch).toHaveBeenCalledWith({ title: "Launch plan" })
        await expect(onDiscard).not.toHaveBeenCalled()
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
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Add subpage" }))
        await waitFor(() => expect(context.canvas.getByRole("textbox", { name: "Page title" })).toHaveFocus(), {
            timeout: SAVE_WAIT_MS,
        })
        await context.userEvent.keyboard("Plan")
        await waitFor(() => expect(onPatch).toHaveBeenCalledWith({ title: "Plan" }), { timeout: SAVE_WAIT_MS })
        history.current?.back()
        await waitFor(() =>
            expect(context.canvas.getByRole("textbox", { name: "Page title" })).toHaveValue("SSO rollout"),
        )
        await waitFor(() => expect(onSaved).toHaveBeenCalled(), { timeout: SAVE_WAIT_MS })
        await expect(onDiscard).not.toHaveBeenCalled()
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
                return HttpResponse.json({ ...subpage, ...change, version: 2 })
            }),
        )
    },
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Add subpage" }))
        await waitFor(() => expect(context.canvas.getByRole("textbox", { name: "Page title" })).toHaveFocus(), {
            timeout: SAVE_WAIT_MS,
        })
        await context.userEvent.keyboard("Plan")
        await waitFor(() => expect(onPatch).toHaveBeenCalledWith({ title: "Plan" }), { timeout: SAVE_WAIT_MS })
        history.current?.back()
        await waitFor(() =>
            expect(context.canvas.getByRole("textbox", { name: "Page title" })).toHaveValue("SSO rollout"),
        )
        const subpages = within(context.canvas.getByRole("navigation", { name: "Subpages" }))
        await expect(await subpages.findByRole("link", { name: /Plan/ })).toBeVisible()
        await expect(subpages.queryByText("Untitled")).toBeNull()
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
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Page actions" }))
        await context.userEvent.click(await within(document.body).findByRole("menuitem", { name: "Move to…" }))
        await context.userEvent.click(await within(document.body).findByRole("option", { name: /Release checklist/ }))
        await waitFor(() => expect(onPatch).toHaveBeenCalledWith({ parent_id: sampleTreePages[3]?.page_id }))
    },
})

export const MoveToFromCommandMenu = meta.story({
    render: pageAt(`sso-rollout-${nested.page_id}`),
    beforeEach: ({ msw }) =>
        msw.use(
            getPage(nested),
            http.get("/api/workspaces/acme/pages", () => HttpResponse.json(sampleTreePages)),
        ),
    play: async (context) => {
        // GIVEN a nested page
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Page title" })

        // WHEN Move to is chosen in the command menu
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.click(await within(document.body).findByText("Move to…"))

        // THEN the move-to picker opens centered
        const option = await within(document.body).findByRole("option", { name: /Release checklist/ })
        await expect(option.closest("[data-slot=dialog-content]")).not.toBeNull()
    },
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

const loaded = ({ canvasElement }: Parameters<typeof settled>[0]) =>
    within(canvasElement).findByRole("textbox", { name: "Page title" })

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
    play: async (context) => {
        await settled(context)
        await loaded(context)
        const trail = within(await context.canvas.findByRole("navigation", { name: "Breadcrumb" }))
        await expect(await trail.findByRole("button", { name: "Release checklist: pages nearby" })).toBeVisible()
        await expect(trail.getByRole("link", { name: "Wiki" })).toBeVisible()
    },
})

export const DepthOneCrumbs = meta.story({
    render: pageAt(`sso-rollout-${nested.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage(nested)),
    play: async (context) => {
        await settled(context)
        await loaded(context)
        const trail = within(await context.canvas.findByRole("navigation", { name: "Breadcrumb" }))
        await expect(
            await trail.findByRole("button", { name: "Mobile handbook: open or pick a subpage" }),
        ).toBeVisible()
        await expect(trail.getByRole("button", { name: "SSO rollout: pages nearby" })).toBeVisible()
    },
})

export const DepthFourCrumbs = meta.story({
    render: crumbsFor(depthFour),
    beforeEach: ({ msw }) => msw.use(...treeHandlers(depthFour)),
    play: async (context) => {
        await settled(context)
        await loaded(context)
        const trail = within(await context.canvas.findByRole("navigation", { name: "Breadcrumb" }))
        await expect(await trail.findByRole("link", { name: "Mobile app" })).toBeVisible()
        await context.userEvent.click(
            trail.getAllByRole("button", { name: "Show hidden breadcrumbs" })[0] as HTMLElement,
        )
        await expect(await within(document.body).findByRole("menuitem", { name: "Operations" })).toBeVisible()
        await context.userEvent.keyboard("{Escape}")
        await expect(trail.getByRole("link", { name: "Pages" })).toBeVisible()
        await expect(trail.getByRole("button", { name: "Store review: open or pick a subpage" })).toBeVisible()
        await expect(trail.getByRole("button", { name: "Rollback steps: pages nearby" })).toBeVisible()
    },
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
    play: async (context) => {
        await settled(context)
        await expectCurrentCrumbVisible(context)
    },
})

export const CrumbMenuNavigates = meta.story({
    render: pageAt(`sso-rollout-${nested.page_id}`),
    beforeEach: ({ msw }) =>
        msw.use(
            getPage(nested),
            http.get("/api/workspaces/acme/pages", () => HttpResponse.json(sampleTreePages)),
        ),
    play: async (context) => {
        await settled(context)
        await loaded(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "SSO rollout: pages nearby" }))
        const menu = within(await within(document.body).findByRole("dialog"))
        await expect(await menu.findByText("In Mobile handbook")).toBeVisible()
        await expect(menu.getByRole("option", { name: /SSO rollout/ })).toBeVisible()
        await expect(menu.getByText("Subpages")).toBeVisible()
        await context.userEvent.click(menu.getByRole("option", { name: "On-call" }))
        await waitFor(() => expect(history.current?.location.pathname).toContain("on-call-"))
    },
})

export const CrumbMenuOpenDark = meta.story({
    render: pageAt(`sso-rollout-${nested.page_id}`),
    beforeEach: ({ msw }) =>
        msw.use(
            getPage(nested),
            http.get("/api/workspaces/acme/pages", () => HttpResponse.json(sampleTreePages)),
        ),
    globals: { theme: "dark" },
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "SSO rollout: pages nearby" }))
        await expect(await within(document.body).findByText("In Mobile handbook")).toBeVisible()
    },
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
    play: async (context) => {
        await settled(context)
        const subpages = within(await context.canvas.findByRole("navigation", { name: "Subpages" }))
        await expect(subpages.getAllByRole("link")).toHaveLength(3)
    },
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
    play: async (context) => {
        await settled(context)
        const title = await context.canvas.findByRole("textbox", { name: "Page title" })
        await context.userEvent.clear(title)
        await context.userEvent.type(title, "Renamed while offline")
        await context.userEvent.tab()
        await waitFor(() => expect(title).toHaveValue(page.title), { timeout: ERROR_WAIT_MS })
    },
})

export const LongUnbrokenTitleMobile = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage()),
    globals: { viewport: MOBILE },
    play: async (context) => {
        await settled(context)
        const title = await context.canvas.findByRole("textbox", { name: "Page title" })
        await context.userEvent.clear(title)
        await context.userEvent.click(title)
        await context.userEvent.paste("L".repeat(255))
        await expect(title.getBoundingClientRect().width).toBeLessThanOrEqual(
            (title.closest("article") as HTMLElement).clientWidth,
        )
    },
})

export const PropertiesBelowBodyOnPhone = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage()),
    globals: { viewport: MOBILE },
    play: async (context) => {
        await settled(context)
        const title = await context.canvas.findByRole("textbox", { name: "Page title" })
        const properties = await context.canvas.findByRole("button", { name: "Properties" })
        await expect(title.compareDocumentPosition(properties) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        await expect(properties.getBoundingClientRect().top).toBeGreaterThan(title.getBoundingClientRect().bottom)
    },
})

const outlined = samplePageDetail({
    body: ["Before the freeze", "Cut the release branch", "Ship it"]
        .map((title) => `## ${title}\n\n${"Each step keeps the release moving.\n\n".repeat(20)}`)
        .join(""),
})

export const OutlineBesideTheProperties = meta.story({
    render: pageAt(`release-checklist-${page.page_id}`),
    beforeEach: ({ msw }) => msw.use(getPage(outlined)),
    play: async (context) => {
        await settled(context)
        const nav = await context.canvas.findByRole("navigation", { name: "On this page" })
        await expect(nav).toBeVisible()
        await expect(within(nav).getByRole("button", { name: "Ship it" })).toBeInTheDocument()
    },
})
