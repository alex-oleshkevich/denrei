import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PlanReplyUndo } from "./PlanReplyUndo"

const meta = preview.meta({
    title: "Blocks/Plans/Plan reply undo",
    component: PlanReplyUndo,
    args: { onUndo: fn() },
})

export const Default = meta.story({})
