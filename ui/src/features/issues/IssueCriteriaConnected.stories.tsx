import { Toaster } from "@denrei/kit/components/ui/toast"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { HttpResponse, http } from "msw"
import { useState } from "react"
import { expect, waitFor } from "storybook/test"
import { sampleCriteria, sampleIssues } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueCriteriaConnected } from "./IssueCriteriaConnected"

const queryClient = new QueryClient()
const issue = sampleIssues[0]

const criteriaOf = (workspace: string, respond: () => Response) => ({
    beforeEach: ({ msw }: { msw: { use: (...handlers: never[]) => void } }) =>
        msw.use(
            http.get(`/api/workspaces/${workspace}/projects/:projectId/issues/:issueId/criteria`, respond) as never,
        ),
})

const withCriteria = (workspace: string) =>
    criteriaOf(workspace, () => HttpResponse.json({ issue_id: issue?.issue_id, criteria: sampleCriteria }))

function Connected({ workspace }: { workspace: string }) {
    const [isAdding, setAdding] = useState(false)
    return (
        <IssueCriteriaConnected
            workspace={workspace}
            project_id={issue?.project_id ?? ""}
            issue_id={issue?.issue_id ?? ""}
            isAdding={isAdding}
            onAddingChange={setAdding}
        />
    )
}

const meta = preview.meta({
    title: "Blocks/Issues/Issue criteria connected",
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

export const WithCriteria = meta.story({
    render: () => <Connected workspace="criteria-conn-list" />,
    ...withCriteria("criteria-conn-list"),
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("group", { name: "Acceptance criteria" })).toBeVisible())
        await expect(canvas.getByText(sampleCriteria[0]?.text ?? "")).toBeVisible()
    },
})

export const WithoutCriteria = meta.story({
    render: () => <Connected workspace="criteria-conn-empty" />,
    ...criteriaOf("criteria-conn-empty", () => HttpResponse.json({ issue_id: issue?.issue_id, criteria: [] })),
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("button", { name: "Add acceptance criteria" })).toBeVisible())
    },
})

export const LoadFails = meta.story({
    render: () => <Connected workspace="criteria-conn-error" />,
    ...criteriaOf("criteria-conn-error", () => new HttpResponse(null, { status: 500 })),
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByText("Could not load the acceptance criteria.")).toBeVisible())
        await expect(canvas.getByRole("button", { name: "Retry" })).toBeVisible()
    },
})
