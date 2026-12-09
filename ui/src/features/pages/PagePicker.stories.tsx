import { Button } from "@denrei/kit/components/ui/button"
import { closeWithEscape, OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { QueryClientProvider } from "@tanstack/react-query"
import { HttpResponse, http } from "msw"
import { expect, fn, screen, waitFor } from "storybook/test"
import { queryClient } from "@/lib/query-client"
import preview from "../../../.storybook/preview"
import { PagePicker } from "./PagePicker"
import { samplePages } from "./pages-sample"

const SEARCH_URL = "/api/workspaces/acme/pages/search"

const meta = preview.meta({
    title: "Blocks/Pages/PagePicker",
    component: PagePicker,
    args: {
        workspace: "acme",
        onSelect: fn(),
        children: <Button variant="outline">Add page</Button>,
    },
    parameters: { layout: "padded" },
    decorators: [
        (Story) => (
            <QueryClientProvider client={queryClient}>
                <Story />
            </QueryClientProvider>
        ),
    ],
    beforeEach: ({ msw }) => {
        queryClient.clear()
        msw.use(
            http.get(SEARCH_URL, ({ request }) => {
                const query = new URL(request.url).searchParams.get("q")?.toLowerCase() ?? ""
                return HttpResponse.json(samplePages.filter((page) => page.title.toLowerCase().includes(query)))
            }),
        )
    },
})

export const Default = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add page" }))
        await screen.findByRole("option", { name: /Release checklist/ })
        await waitFor(() => expect(screen.getByRole("option", { name: /Release checklist/ })).toBeVisible())
        await waitFor(() => expect(screen.getByRole("option", { name: /Runbook/ })).toBeVisible())
    },
})

export const Search = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add page" }))
        await userEvent.type(await screen.findByPlaceholderText("Add a page…"), "run")
        await waitFor(() => expect(screen.queryByRole("option", { name: /Release checklist/ })).toBeNull())
        await waitFor(() => expect(screen.getByRole("option", { name: /Runbook/ })).toBeVisible())
    },
})

export const Select = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add page" }))
        await userEvent.click(await screen.findByRole("option", { name: /Runbook/ }))
        await expect(args.onSelect).toHaveBeenCalledWith(expect.objectContaining({ title: "Runbook" }))
        await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull())
    },
})

export const NoMatch = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add page" }))
        await userEvent.type(await screen.findByPlaceholderText("Add a page…"), "zzz")
        await waitFor(() => expect(screen.getByText("No pages found")).toBeVisible())
    },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Add page" })
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape("[data-slot=popover-content]"),
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})

export const Dark = meta.story({
    globals: { theme: "dark" },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add page" }))
        await screen.findByRole("option", { name: /Runbook/ })
        await waitFor(() => expect(screen.getByRole("option", { name: /Runbook/ })).toBeVisible())
    },
})
