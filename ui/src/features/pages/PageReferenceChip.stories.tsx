import { QueryClientProvider } from "@tanstack/react-query"
import { delay, HttpResponse, http } from "msw"
import { expect } from "storybook/test"
import { queryClient } from "@/lib/query-client"
import preview from "../../../.storybook/preview"
import { PageReferenceChip } from "./PageReferenceChip"
import { samplePageDetail } from "./pages-sample"

const page = samplePageDetail({ title: "Runbook" })
const LOADING_MS = 600000
const ERROR_WAIT_MS = 15000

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
    beforeEach: ({ msw }) => msw.use(http.get("/api/workspaces/acme/pages/:pageId", () => HttpResponse.json(page))),
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("link", { name: "Runbook" })).toHaveAttribute(
            "href",
            `/acme/pages/runbook-${page.page_id}`,
        )
    },
})

export const Plain = meta.story({
    beforeEach: ({ msw }) => msw.use(http.get("/api/workspaces/acme/pages/:pageId", () => HttpResponse.json(page))),
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Runbook")).toBeVisible()
        await expect(canvas.queryByRole("link")).toBeNull()
    },
})

export const Loading = meta.story({
    beforeEach: ({ msw }) =>
        msw.use(
            http.get("/api/workspaces/acme/pages/:pageId", async () => {
                await delay(LOADING_MS)
                return HttpResponse.json(page)
            }),
        ),
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Loading")).toBeVisible()
    },
})

export const Missing = meta.story({
    beforeEach: ({ msw }) =>
        msw.use(
            http.get("/api/workspaces/acme/pages/:pageId", () =>
                HttpResponse.json({ message: "Not found" }, { status: 404 }),
            ),
        ),
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Unknown page", undefined, { timeout: ERROR_WAIT_MS })).toBeVisible()
    },
})
