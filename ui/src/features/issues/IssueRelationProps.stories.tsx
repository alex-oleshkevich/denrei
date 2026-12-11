import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { HttpResponse, http } from "msw"
import { expect, fn, screen, waitFor } from "storybook/test"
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
    play: async ({ canvas }) => {
        for (const name of ["Add blocker", "Add blocked issue", "Add related issue", "Mark as duplicate"])
            await expect(canvas.getByRole("button", { name })).toBeVisible()
        await expect(canvas.queryByRole("link")).toBeNull()
        await expect(canvas.queryByText("Duplicates")).toBeNull()
    },
})

export const WithRelations = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getAllByRole("link")).toHaveLength(sampleRelations.length)
        await expect(canvas.getByRole("heading", { name: "Blocked by" })).not.toHaveTextContent(/\d/)
        await expect(canvas.queryByRole("button", { name: "Mark as duplicate" })).toBeNull()
    },
})

export const ReverseDuplicatesHaveNoAddRow = meta.story({
    args: { relations: [relationTo(4, "duplicates")] },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("heading", { name: "Duplicates" })).toBeVisible()
    },
})

/** GIVEN the aside "Add blocker" WHEN an issue is picked THEN it is added as a blocker. */
export const AddsABlocker = meta.story({
    args: { relations: [] },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add blocker" }))
        await userEvent.click(await screen.findByRole("option", { name: /^MOB-9 / }))
        await expect(args.onAdd).toHaveBeenCalledWith("blocked_by", sampleIssues[3]?.issue_id)
    },
})

export const PickerOmitsRelatedAndSelf = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add blocker" }))
        await waitFor(() => expect(screen.getByRole("option", { name: /^MOB-9 / })).toBeVisible())
        await expect(screen.queryByRole("option", { name: /^MOB-12 / })).toBeNull()
        await expect(screen.queryByRole("option", { name: /^MOB-11 / })).toBeNull()
    },
})

export const MarkAsDuplicateOpen = meta.story({
    args: { relations: [], open: "duplicate_of", onOpenChange: () => fn() },
    play: async () => {
        await waitFor(() => expect(screen.getByPlaceholderText("Mark as duplicate of…")).toBeVisible())
    },
})

export const MarkAsDuplicatePicks = meta.story({
    args: { relations: [], open: "duplicate_of", onOpenChange: () => fn() },
    play: async ({ args, userEvent }) => {
        await userEvent.click(await screen.findByRole("option", { name: /^MOB-9 / }))
        await expect(args.onAdd).toHaveBeenCalledWith("duplicate_of", sampleIssues[3]?.issue_id)
    },
})

/** GIVEN the aside "Add related issue" WHEN the user searches for an issue of another project THEN it is listed and added. */
export const AddsAnIssueOfAnotherProject = meta.story({
    args: { relations: [] },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add related issue" }))
        await userEvent.type(await screen.findByPlaceholderText("Add related issue…"), "WEB-3")
        await userEvent.click(await screen.findByRole("option", { name: /^WEB-3 / }))
        await expect(args.onAdd).toHaveBeenCalledWith("related", "other-project-issue")
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
