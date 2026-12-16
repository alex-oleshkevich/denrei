import { Button } from "@denrei/kit/components/ui/button"
import { QueryClientProvider } from "@tanstack/react-query"
import { HttpResponse, http } from "msw"
import { fn } from "storybook/test"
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

export const Default = meta.story({})

export const Search = meta.story({})

export const Select = meta.story({})

export const NoMatch = meta.story({})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
})

export const Dark = meta.story({
    globals: { theme: "dark" },
})
