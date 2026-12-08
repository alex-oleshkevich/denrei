import { Toaster } from "@denrei/kit/components/ui/toast"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { HttpResponse, http } from "msw"
import { expect, waitFor } from "storybook/test"
import { sampleIssues, sampleStatuses } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueRelationsAside, IssueRelationsSection } from "./IssueRelationsConnected"
import { relationTo } from "./relation-samples"
import type { Relation } from "./relations-data"

const queryClient = new QueryClient()
const issue = sampleIssues[0]
const scope = (workspace: string) => ({
    workspace,
    project_id: issue?.project_id ?? "",
    issue_id: issue?.issue_id ?? "",
})

const relationsOf = (workspace: string, relations: Relation[]) => ({
    beforeEach: ({ msw }: { msw: { use: (...handlers: never[]) => void } }) =>
        msw.use(
            http.get(`/api/workspaces/${workspace}/projects/:projectId/issues/:issueId/relations`, () =>
                HttpResponse.json({ issue_id: issue?.issue_id, relations }),
            ) as never,
        ),
})

const meta = preview.meta({
    title: "Blocks/Issues/Issue relations connected",
    decorators: [
        (Story) => (
            <QueryClientProvider client={queryClient}>
                <Toaster>
                    <div className="@container/main w-full max-w-3xl">
                        <Story />
                    </div>
                </Toaster>
            </QueryClientProvider>
        ),
    ],
})

export const SectionWithRelations = meta.story({
    render: () => <IssueRelationsSection {...scope("conn-section")} statuses={sampleStatuses} />,
    ...relationsOf("conn-section", [relationTo(1, "blocked_by"), relationTo(3, "blocks")]),
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("button", { name: "Relations" })).toBeVisible())
        await expect(canvas.getAllByRole("link")).toHaveLength(2)
    },
})

export const SectionWithoutRelations = meta.story({
    render: () => <IssueRelationsSection {...scope("conn-section-empty")} statuses={sampleStatuses} />,
    ...relationsOf("conn-section-empty", []),
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("button", { name: "Relations" })).toBeNull()
    },
})

export const AsideWithoutRelations = meta.story({
    render: () => (
        <div className="w-72">
            <IssueRelationsAside {...scope("conn-aside-empty")} statuses={sampleStatuses} />
        </div>
    ),
    ...relationsOf("conn-aside-empty", []),
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("button", { name: "Mark as duplicate" })).toBeVisible())
    },
})

export const AsideHidesDuplicateAddRowWhenDuplicate = meta.story({
    render: () => (
        <div className="w-72">
            <IssueRelationsAside {...scope("conn-aside-duplicate")} statuses={sampleStatuses} />
        </div>
    ),
    ...relationsOf("conn-aside-duplicate", [relationTo(5, "duplicate_of")]),
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("link")).toBeVisible())
        await expect(canvas.queryByRole("button", { name: "Mark as duplicate" })).toBeNull()
    },
})
