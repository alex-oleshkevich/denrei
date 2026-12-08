import { expect, fn, waitFor } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { AddFactLine } from "./AddFactLine"

const meta = preview.meta({
    title: "Blocks/Settings/AddFactLine",
    component: AddFactLine,
    args: { kind: "decision", onAdd: fn(async () => true), onClose: fn() },
})

export const Default = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await expect(canvas.getByRole("button", { name: "Add" })).toBeDisabled()
        await userEvent.type(canvas.getByLabelText("New fact"), "Refunds settle in 3 days{Enter}")
        await waitFor(() =>
            expect(args.onAdd).toHaveBeenCalledWith({ kind: "decision", text: "Refunds settle in 3 days" }),
        )
    },
})

export const Constraint = meta.story({ args: { kind: "constraint" } })
