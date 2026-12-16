import { Toaster } from "@denrei/kit/components/ui/toast"
import { QueryClientProvider } from "@tanstack/react-query"
import { HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import { queryClient } from "@/lib/query-client"
import preview from "../../../.storybook/preview"
import { EpicPages } from "./EpicPages"

const PAGES_URL = "/api/workspaces/acme/projects/p1/epics/e1/pages"
const samplePage = (index: number, change: Record<string, unknown> = {}) => ({
    page_id: `01900000-0000-7000-8000-${String(index).padStart(12, "0")}`,
    project_id: null,
    home: "wiki",
    parent_id: null,
    sort_order: 1,
    title: `Page ${index}`,
    icon: null,
    version: 1,
    author_id: "01900000-0000-7000-8000-0000000000a1",
    created_at: "2026-12-01T09:00:00Z",
    updated_at: "2026-12-02T09:00:00Z",
    deleted_at: null,
    ...change,
})
const attached = [samplePage(1, { title: "Release checklist", icon: "📦" }), samplePage(2, { title: "Runbook" })]
const trashed = samplePage(3, { title: "Old notes", deleted_at: "2026-12-05T09:00:00Z" })

const meta = preview.meta({
    title: "Blocks/Epics/EpicPages",
    component: EpicPages,
    args: { workspace: "acme", projectId: "p1", epicId: "e1" },
    decorators: [
        (Story) => (
            <QueryClientProvider client={queryClient}>
                <Toaster>
                    <div className="w-72 p-4">
                        <Story />
                    </div>
                </Toaster>
            </QueryClientProvider>
        ),
    ],
    beforeEach: () => queryClient.clear(),
})

const mockPages = (pages: unknown[]) => http.get(PAGES_URL, () => HttpResponse.json(pages))

export const Loaded = meta.story({
    beforeEach: ({ msw }) => msw.use(mockPages(attached)),
})

export const Empty = meta.story({
    beforeEach: ({ msw }) => msw.use(mockPages([])),
})

export const TrashedPage = meta.story({
    beforeEach: ({ msw }) => msw.use(mockPages([...attached, trashed])),
})

export const LongTitle = meta.story({
    beforeEach: ({ msw }) =>
        msw.use(mockPages([samplePage(3, { title: "Quarterly release checklist for the mobile app ".repeat(4) })])),
})

const onAttach = fn()
const onDetach = fn()

export const AddPage = meta.story({
    beforeEach: ({ msw }) => {
        onAttach.mockClear()
        let pages = attached.slice(0, 1)
        msw.use(
            http.get(PAGES_URL, () => HttpResponse.json(pages)),
            http.get("/api/workspaces/acme/pages/search", () => HttpResponse.json([attached[1]])),
            http.put(`${PAGES_URL}/:pageId`, ({ params }) => {
                onAttach(params.pageId)
                pages = attached
                return new HttpResponse(null, { status: 204 })
            }),
        )
    },
})

export const RemovePage = meta.story({
    beforeEach: ({ msw }) => {
        onDetach.mockClear()
        let pages = attached
        msw.use(
            http.get(PAGES_URL, () => HttpResponse.json(pages)),
            http.delete(`${PAGES_URL}/:pageId`, ({ params }) => {
                onDetach(params.pageId)
                pages = attached.slice(0, 1)
                return new HttpResponse(null, { status: 204 })
            }),
        )
    },
})

export const AttachFails = meta.story({
    beforeEach: ({ msw }) =>
        msw.use(
            mockPages([]),
            http.get("/api/workspaces/acme/pages/search", () => HttpResponse.json([attached[1]])),
            http.put(`${PAGES_URL}/:pageId`, () => HttpResponse.json({ message: "Page not found" }, { status: 404 })),
        ),
})

export const Dark = meta.story({
    globals: { theme: "dark" },
    beforeEach: ({ msw }) => msw.use(mockPages([...attached, trashed])),
})
