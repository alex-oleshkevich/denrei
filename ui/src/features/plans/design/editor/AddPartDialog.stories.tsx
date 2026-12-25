import { fn } from "storybook/test"
import preview from "../../../../../.storybook/preview"
import { actionComponent } from "../mockups/mockups-sample"
import { AddPartDialog } from "./AddPartDialog"

const meta = preview.meta({
    title: "Blocks/Plans/Design/AddPartDialog",
    component: AddPartDialog,
    args: { title: "Add below", components: [actionComponent], onAdd: fn(), onClose: fn() },
})

export const Open = meta.story({})
