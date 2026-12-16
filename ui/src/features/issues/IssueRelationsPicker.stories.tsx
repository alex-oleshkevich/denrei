import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import { sampleIssues } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueRelationsPicker } from "./IssueRelationsPicker"
import { relationTo } from "./relation-samples"
import type { RelatedIssue } from "./relations-data"

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const otherProjectIssue: RelatedIssue = {
    ...relationTo(1, "related").issue,
    issue_id: "other-project-issue",
    project_id: "other-project",
    key: "WEB-3",
    title: "Checkout page flickers",
}
const searchable: RelatedIssue[] = [
    ...sampleIssues.map((_, index) => relationTo(index, "related").issue),
    otherProjectIssue,
]

const searchFor = (slug: string, respond: (query: string) => Response) =>
    http.get(`/api/workspaces/${slug}/issues`, ({ request }) =>
        respond((new URL(request.url).searchParams.get("q") ?? "").toLowerCase()),
    )

const meta = preview.meta({
    title: "Blocks/Issues/Issue relations picker",
    component: IssueRelationsPicker,
    args: {
        workspace: "picker-results",
        excludedIds: [],
        placeholder: "Add related issue…",
        onSelect: fn(),
        children: <button type="button">Add related issue</button>,
    },
    decorators: [
        (Story) => (
            <QueryClientProvider client={queryClient}>
                <div className="h-[420px] w-72">
                    <Story />
                </div>
            </QueryClientProvider>
        ),
    ],
})

/** GIVEN issues in several projects WHEN the user types a key THEN the match from another project is picked. */
export const SearchAndPick = meta.story({
    beforeEach: ({ msw }) =>
        msw.use(
            searchFor("picker-results", (query) =>
                HttpResponse.json(
                    searchable.filter((issue) => `${issue.key} ${issue.title}`.toLowerCase().includes(query)),
                ),
            ),
        ),
})

export const PicksFirstResultWithEnter = meta.story({
    beforeEach: ({ msw }) =>
        msw.use(
            searchFor("picker-results", (query) =>
                HttpResponse.json(
                    searchable.filter((issue) => `${issue.key} ${issue.title}`.toLowerCase().includes(query)),
                ),
            ),
        ),
})

export const NoResults = meta.story({
    args: { workspace: "picker-empty" },
    beforeEach: ({ msw }) => msw.use(searchFor("picker-empty", () => HttpResponse.json([]))),
})

export const SearchFails = meta.story({
    args: { workspace: "picker-error" },
    beforeEach: ({ msw }) => msw.use(searchFor("picker-error", () => new HttpResponse(null, { status: 500 }))),
})

export const ExcludesRelatedIssues = meta.story({
    args: { workspace: "picker-excluded", excludedIds: [searchable[1]?.issue_id ?? ""] },
    beforeEach: ({ msw }) => msw.use(searchFor("picker-excluded", () => HttpResponse.json(searchable))),
})
