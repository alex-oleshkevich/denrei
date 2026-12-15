import { QueryClientProvider } from "@tanstack/react-query"
import { delay, HttpResponse, http } from "msw"
import { expect } from "storybook/test"
import { queryClient } from "@/lib/query-client"
import preview from "../../../.storybook/preview"
import { PageReferenceChip } from "./PageReferenceChip"
import { samplePage, samplePageDetail } from "./pages-sample"

const page = samplePageDetail({ title: "Runbook" })
const target = { id: page.page_id, kind: "page", title: page.title, home: "wiki", state: "live" }
const other = samplePage(2, { title: "Handbook" })
const requests: string[] = []
const LOADING_MS = 600000

const meta = preview.meta({
    component: PageReferenceChip,
    title: "Blocks/Pages/Page reference chip",
    args: { workspace: "acme", page_id: page.page_id },
    decorators: [
        (Story) => (
            <QueryClientProvider client={queryClient}>
                <Story />
            </QueryClientProvider>
        ),
    ],
    beforeEach: () => queryClient.clear(),
})

export const Linked = meta.story({
    args: { linked: true },
    beforeEach: ({ msw }) => msw.use(http.get("/api/workspaces/acme/link-targets", () => HttpResponse.json([target]))),
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("link", { name: "Runbook" })).toHaveAttribute(
            "href",
            `/acme/pages/runbook-${page.page_id}`,
        )
    },
})

const EPIC_ID = "3f2b8c1e-5a47-4d9e-9b60-1c2d3e4f5a6b"
const epicTarget = { id: EPIC_ID, kind: "epic", title: "Offline sync", home: "MOB", state: "live" }

export const LinkedEpic = meta.story({
    args: { page_id: EPIC_ID, kind: "epic", linked: true },
    beforeEach: ({ msw }) =>
        msw.use(http.get("/api/workspaces/acme/link-targets", () => HttpResponse.json([epicTarget]))),
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("link", { name: "Offline sync" })).toHaveAttribute(
            "href",
            `/acme/projects/MOB/epics/${EPIC_ID}`,
        )
    },
})

export const DeletedEpic = meta.story({
    args: { page_id: "e1", kind: "epic" },
    beforeEach: ({ msw }) => msw.use(http.get("/api/workspaces/acme/link-targets", () => HttpResponse.json([]))),
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Deleted epic")).toBeVisible()
    },
})

export const Plain = meta.story({
    beforeEach: ({ msw }) => msw.use(http.get("/api/workspaces/acme/link-targets", () => HttpResponse.json([target]))),
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Runbook")).toBeVisible()
        await expect(canvas.queryByRole("link")).toBeNull()
    },
})

export const Loading = meta.story({
    beforeEach: ({ msw }) =>
        msw.use(
            http.get("/api/workspaces/acme/link-targets", async () => {
                await delay(LOADING_MS)
                return HttpResponse.json([target])
            }),
        ),
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Loading")).toBeVisible()
    },
})

export const Missing = meta.story({
    beforeEach: ({ msw }) => msw.use(http.get("/api/workspaces/acme/link-targets", () => HttpResponse.json([]))),
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Unknown page")).toBeVisible()
    },
})

export const Trashed = meta.story({
    beforeEach: ({ msw }) =>
        msw.use(
            http.get("/api/workspaces/acme/link-targets", () => HttpResponse.json([{ ...target, state: "trashed" }])),
        ),
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Unknown page")).toBeVisible()
    },
})

export const Batched = meta.story({
    render: (args) => (
        <>
            <PageReferenceChip {...args} />
            <PageReferenceChip {...args} page_id={other.page_id} />
        </>
    ),
    beforeEach: ({ msw }) => {
        requests.length = 0
        msw.use(
            http.get("/api/workspaces/acme/link-targets", ({ request }) => {
                requests.push(new URL(request.url).searchParams.get("ids") ?? "")
                return HttpResponse.json([target, { ...target, id: other.page_id, title: "Handbook" }])
            }),
        )
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Runbook")).toBeVisible()
        await expect(await canvas.findByText("Handbook")).toBeVisible()
        await expect(requests).toEqual([`${page.page_id},${other.page_id}`])
    },
})
