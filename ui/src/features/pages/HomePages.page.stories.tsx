import { INTERACTION_BUDGET_MS, p95ToFrameReady, typeInto } from "@denrei/kit/test/perf"
import type { RouterHistory } from "@tanstack/react-router"
import { HttpResponse, http } from "msw"
import { expect, fn, waitFor } from "storybook/test"
import { Route as ProjectAll } from "@/routes/$workspace/projects.$key.pages.all"
import { Route as WikiAll } from "@/routes/$workspace/wiki.all"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { HomePages } from "./HomePages"
import { manyPages, samplePage, samplePageDetail, samplePages, sampleTrashedPages } from "./pages-sample"

const ERROR_WAIT_MS = 15000
const onRestore = fn()
const onCreate = fn()
const OTHER_AUTHOR_ID = "01900000-0000-7000-8000-0000000000a9"
const history: { current?: RouterHistory } = {}

const listFor = (pages = samplePages, trashedPages = sampleTrashedPages) =>
    http.get("/api/workspaces/acme/pages", ({ request }) =>
        HttpResponse.json(new URL(request.url).searchParams.get("trashed") === "true" ? trashedPages : pages),
    )

const allAt = (search?: Record<string, string>) => () => (
    <AppAt to={WikiAll.to} params={{ workspace: "acme" }} search={search} historyRef={history} user={sampleUser} />
)

const meta = preview.meta({
    title: "Pages/Pages/All pages",
    component: HomePages,
    parameters: screen,
    beforeEach: ({ msw }) => msw.use(listFor()),
})

export const Default = meta.story({
    render: allAt(),
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("link", { name: /Release checklist/ })).toBeVisible()
        await expect(context.canvas.getByRole("button", { name: "New page" })).toBeVisible()
        await expect(context.canvas.getByRole("link", { name: "Pages" })).toHaveAttribute("href", "/acme/wiki")
        await expect(context.canvas.getByText("Updated")).toBeVisible()
        await expect(context.canvas.getByRole("tab", { name: "All", selected: true })).toBeVisible()
    },
})

export const CreatedByMe = meta.story({
    render: allAt(),
    beforeEach: ({ msw }) =>
        msw.use(listFor([...samplePages, samplePage(9, { title: "Not mine", author_id: OTHER_AUTHOR_ID })])),
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Not mine")).toBeVisible()
        await context.userEvent.click(context.canvas.getByRole("tab", { name: "Created by me" }))
        await waitFor(() => expect(context.canvas.queryByText("Not mine")).toBeNull())
        await expect(context.canvas.getByRole("link", { name: /Release checklist/ })).toBeVisible()
        await expect(history.current?.location.search).toContain("author=me")
    },
})

export const Empty = meta.story({
    render: allAt(),
    beforeEach: ({ msw }) => msw.use(listFor([], [])),
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("No pages yet")).toBeVisible()
    },
})

export const TrashedFilter = meta.story({
    render: allAt({ trashed: "1" }),
    beforeEach: ({ msw }) => {
        onRestore.mockClear()
        msw.use(
            http.post("/api/workspaces/acme/pages/:pageId/restore", () => {
                onRestore()
                return HttpResponse.json(samplePageDetail())
            }),
        )
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Draft pricing")).toBeVisible()
        await context.userEvent.click(context.canvas.getByRole("button", { name: "Restore Old notes" }))
        await waitFor(() => expect(onRestore).toHaveBeenCalledTimes(1))
    },
})

export const NoMatchClearsFilters = meta.story({
    render: allAt(),
    play: async (context) => {
        await settled(context)
        await context.userEvent.type(await context.canvas.findByRole("textbox", { name: "Search pages" }), "zzz")
        await expect(await context.canvas.findByText("No pages match")).toBeVisible()
        await context.userEvent.click(context.canvas.getByRole("button", { name: "Clear filters" }))
        await expect(await context.canvas.findByRole("link", { name: /Release checklist/ })).toBeVisible()
    },
})

export const PerfSearchThousandPages = meta.story({
    tags: ["perf", "!dev"],
    render: allAt(),
    beforeEach: ({ msw }) => msw.use(listFor(manyPages)),
    play: async (context) => {
        await settled(context)
        const input = (await context.canvas.findByRole("textbox", { name: "Search pages" })) as HTMLInputElement
        const p95 = await p95ToFrameReady({ run: () => typeInto(input, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

export const LoadError = meta.story({
    render: allAt(),
    beforeEach: ({ msw }) =>
        msw.use(http.get("/api/workspaces/acme/pages", () => HttpResponse.json({ message: "Boom" }, { status: 500 }))),
    play: async (context) => {
        await settled(context)
        await expect(
            await context.canvas.findByText("Could not load pages", undefined, { timeout: ERROR_WAIT_MS }),
        ).toBeVisible()
    },
})

export const UnknownProject = meta.story({
    render: () => <AppAt to={ProjectAll.to} params={{ workspace: "acme", key: "NOPE" }} user={sampleUser} />,
    play: async (context) => {
        await settled(context)
        await expect((await context.canvas.findAllByText("Page not found"))[0]).toBeVisible()
    },
})

export const NCreatesAPage = meta.story({
    render: allAt(),
    beforeEach: ({ msw }) => {
        onCreate.mockClear()
        msw.use(
            http.post("/api/workspaces/acme/pages", () => {
                onCreate()
                return HttpResponse.json(samplePageDetail())
            }),
        )
    },
    play: async (context) => {
        await settled(context)
        await context.canvas.findByRole("link", { name: /Release checklist/ })
        await context.userEvent.keyboard("n")
        await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1))
    },
})
