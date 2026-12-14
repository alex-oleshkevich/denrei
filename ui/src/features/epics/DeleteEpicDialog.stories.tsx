import { expect, fn, within } from "storybook/test"
import preview from "../../../.storybook/preview"
import { DeleteEpicDialog } from "./DeleteEpicDialog"

const meta = preview.meta({
    title: "Blocks/Epics/Delete epic dialog",
    component: DeleteEpicDialog,
    args: { open: true, onOpenChange: fn(), onConfirm: fn() },
})

export const Open = meta.story({
    play: async ({ args, userEvent }) => {
        // GIVEN the dialog is open
        const dialog = await within(document.body).findByRole("alertdialog", { name: "Delete this epic?" })
        await expect(within(dialog).getByText("Its issues stay in the project, without an epic.")).toBeVisible()

        // WHEN the user confirms
        await userEvent.click(within(dialog).getByRole("button", { name: "Delete epic" }))

        // THEN the handler runs
        await expect(args.onConfirm).toHaveBeenCalledTimes(1)
    },
})
