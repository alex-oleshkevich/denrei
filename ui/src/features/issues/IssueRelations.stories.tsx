import { Toaster } from "@denrei/kit/components/ui/toast"
import { expect, fn } from "storybook/test"
import { sampleStatuses } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueRelations } from "./IssueRelations"
import { sampleRelations } from "./relation-samples"

const meta = preview.meta({
    title: "Blocks/Issues/Issue relations",
    component: IssueRelations,
    args: { workspace: "acme", relations: sampleRelations, statuses: sampleStatuses, onRemove: fn() },
    decorators: [
        (Story) => (
            <Toaster>
                <div className="@container/main w-full max-w-3xl">
                    <Story />
                </div>
            </Toaster>
        ),
    ],
})

/** GIVEN headings THEN no counts are shown. */
export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Relations" })).toBeVisible()
        for (const title of ["Blocked by", "Blocks", "Related", "Duplicate of"])
            await expect(canvas.getByRole("group", { name: title })).toBeVisible()
        await expect(canvas.getByText("Blocked by")).not.toHaveTextContent(/\d/)
        await expect(canvas.getByRole("button", { name: "Relations" })).not.toHaveTextContent(/\d/)
    },
})

/** GIVEN no relations THEN no section is shown. */
export const Empty = meta.story({
    args: { relations: [] },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("button", { name: "Relations" })).toBeNull()
    },
})

/** GIVEN remove (x) THEN the row asks its owner to remove that relation. */
export const RemovesWithTheCross = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /^Remove MOB-.* from Blocks$/ }))
        await expect(args.onRemove).toHaveBeenCalledWith("blocks", expect.objectContaining({ key: "MOB-9" }))
    },
})

export const ClosedIssuesAreMuted = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText(sampleRelations[1]?.issue.title ?? "")).toHaveClass("text-fg-tertiary")
        await expect(canvas.getByText(sampleRelations[0]?.issue.title ?? "")).toHaveClass("text-fg-secondary")
    },
})

export const DuplicatesHaveNoCross = meta.story({
    args: { relations: sampleRelations.slice(4).map((relation) => ({ ...relation, kind: "duplicates" as const })) },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("group", { name: "Duplicates" })).toBeVisible()
        await expect(canvas.queryByRole("button", { name: /^Remove/ })).toBeNull()
    },
})

export const LongTitles = meta.story({
    args: {
        relations: sampleRelations.map((relation) => ({
            ...relation,
            issue: { ...relation.issue, title: relation.issue.title.repeat(5) },
        })),
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
