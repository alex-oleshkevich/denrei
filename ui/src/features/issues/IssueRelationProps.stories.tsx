import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import { sampleIssues, sampleStatuses } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueRelationProps } from "./IssueRelationProps"
import { relationTo, sampleRelations } from "./relation-samples"
import type { RelatedIssue } from "./relations-data"

const otherProjectIssue: RelatedIssue = {
    ...relationTo(1, "related").issue,
    issue_id: "other-project-issue",
    project_id: "other-project",
    key: "WEB-3",
    title: "Checkout page flickers",
}
const queryClient = new QueryClient()
const searchable: RelatedIssue[] = [
    ...sampleIssues.map((_, index) => relationTo(index, "related").issue),
    otherProjectIssue,
]

const meta = preview.meta({
    title: "Blocks/Issues/Issue relation properties",
    component: IssueRelationProps,
    args: {
        workspace: "acme",
        issue_id: sampleIssues[0]?.issue_id ?? "",
        statuses: sampleStatuses,
        relations: sampleRelations,
        onAdd: fn(),
    },
    beforeEach: ({ msw }) =>
        msw.use(
            http.get("/api/workspaces/acme/issues", ({ request }) => {
                const query = (new URL(request.url).searchParams.get("q") ?? "").toLowerCase()
                return HttpResponse.json(
                    searchable
                        .filter((issue) => `${issue.key} ${issue.title}`.toLowerCase().includes(query))
                        .slice(0, 20),
                )
            }),
        ),
    decorators: [
        (Story) => (
            <QueryClientProvider client={queryClient}>
                <div className="w-72">
                    <Story />
                </div>
            </QueryClientProvider>
        ),
    ],
})

/** GIVEN no relations THEN the aside shows only the add rows. */
export const NoRelations = meta.story({
    args: { relations: [] },
})

export const WithRelations = meta.story({})

export const ReverseDuplicatesHaveNoAddRow = meta.story({
    args: { relations: [relationTo(4, "duplicates")] },
})

/** GIVEN the aside "Add blocker" WHEN an issue is picked THEN it is added as a blocker. */
export const AddsABlocker = meta.story({
    args: { relations: [] },
})

export const PickerOmitsRelatedAndSelf = meta.story({})

export const MarkAsDuplicateOpen = meta.story({
    args: { relations: [], open: "duplicate_of", onOpenChange: () => fn() },
})

export const MarkAsDuplicatePicks = meta.story({
    args: { relations: [], open: "duplicate_of", onOpenChange: () => fn() },
})

/** GIVEN the aside "Add related issue" WHEN the user searches for an issue of another project THEN it is listed and added. */
export const AddsAnIssueOfAnotherProject = meta.story({
    args: { relations: [] },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
