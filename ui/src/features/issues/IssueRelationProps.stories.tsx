import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import { sampleIssues } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueRelationProps, IssueRelationsAddMenu } from "./IssueRelationProps"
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
    title: "Blocks/Issues/Issue relation actions",
    component: IssueRelationProps,
    args: {
        workspace: "acme",
        issue_id: sampleIssues[0]?.issue_id ?? "",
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

export const NoRelations = meta.story({
    args: { relations: [] },
})

export const WithRelations = meta.story({})

export const ReverseDuplicatesHaveNoAddRow = meta.story({
    args: { relations: [relationTo(4, "duplicates")] },
})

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

export const AddsAnIssueOfAnotherProject = meta.story({
    args: { relations: [] },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({
    args: { onOpenChange: () => fn() },
    render: (args) => <IssueRelationsAddMenu {...args} />,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
