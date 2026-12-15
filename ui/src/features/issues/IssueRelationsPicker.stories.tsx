import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { HttpResponse, http } from "msw"
import { expect, fn, screen, waitFor } from "storybook/test"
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
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add related issue" }))
        await userEvent.type(await screen.findByPlaceholderText("Add related issue…"), "WEB-3")
        await userEvent.click(await screen.findByRole("option", { name: /^WEB-3 / }))
        await expect(args.onSelect).toHaveBeenCalledWith("other-project-issue")
        await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull())
    },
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
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add related issue" }))
        await userEvent.type(await screen.findByPlaceholderText("Add related issue…"), "WEB-3")
        await waitFor(() =>
            expect(screen.getByRole("option", { name: /^WEB-3 / })).toHaveAttribute("aria-selected", "true"),
        )
        await userEvent.keyboard("{Enter}")
        await expect(args.onSelect).toHaveBeenCalledWith("other-project-issue")
    },
})

export const NoResults = meta.story({
    args: { workspace: "picker-empty" },
    beforeEach: ({ msw }) => msw.use(searchFor("picker-empty", () => HttpResponse.json([]))),
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add related issue" }))
        await waitFor(() => expect(screen.getByText("No issues found")).toBeVisible())
    },
})

export const SearchFails = meta.story({
    args: { workspace: "picker-error" },
    beforeEach: ({ msw }) => msw.use(searchFor("picker-error", () => new HttpResponse(null, { status: 500 }))),
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add related issue" }))
        await waitFor(() => expect(screen.getByText("Could not search issues")).toBeVisible())
    },
})

export const ExcludesRelatedIssues = meta.story({
    args: { workspace: "picker-excluded", excludedIds: [searchable[1]?.issue_id ?? ""] },
    beforeEach: ({ msw }) => msw.use(searchFor("picker-excluded", () => HttpResponse.json(searchable))),
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add related issue" }))
        await waitFor(() => expect(screen.getByRole("option", { name: /^WEB-3 / })).toBeVisible())
        await expect(screen.queryByRole("option", { name: new RegExp(`^${searchable[1]?.key} `) })).toBeNull()
    },
})
