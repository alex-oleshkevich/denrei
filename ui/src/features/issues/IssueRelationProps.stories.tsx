import { expect, fn, screen, waitFor } from "storybook/test"
import { sampleIssues, sampleStatuses } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueRelationProps } from "./IssueRelationProps"
import { relationTo, sampleRelations } from "./relation-samples"

const meta = preview.meta({
    title: "Blocks/Issues/Issue relation properties",
    component: IssueRelationProps,
    args: {
        workspace: "acme",
        projectKey: "MOB",
        issue_id: sampleIssues[0]?.issue_id ?? "",
        issues: sampleIssues,
        statuses: sampleStatuses,
        relations: sampleRelations,
        onAdd: fn(),
    },
    decorators: [
        (Story) => (
            <div className="w-72">
                <Story />
            </div>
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
    args: { relations: [], duplicateOpen: true },
    play: async () => {
        await waitFor(() => expect(screen.getByPlaceholderText("Mark as duplicate of…")).toBeVisible())
    },
})

export const MarkAsDuplicatePicks = meta.story({
    args: { relations: [], duplicateOpen: true, onDuplicateOpenChange: fn() },
    play: async ({ args, userEvent }) => {
        await userEvent.click(await screen.findByRole("option", { name: /^MOB-9 / }))
        await expect(args.onAdd).toHaveBeenCalledWith("duplicate_of", sampleIssues[3]?.issue_id)
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
