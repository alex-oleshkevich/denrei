import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { DeleteEpicDialog } from "./DeleteEpicDialog"

const meta = preview.meta({
    title: "Blocks/Epics/Delete epic dialog",
    component: DeleteEpicDialog,
    args: { open: true, onOpenChange: fn(), onConfirm: fn() },
})

export const Open = meta.story({})
