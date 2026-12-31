import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PlanReplyActions } from "./PlanReplyActions"

const meta = preview.meta({
    title: "Blocks/Plans/Plan reply actions",
    component: PlanReplyActions,
    args: { onUndo: fn() },
})

export const Default = meta.story({})

export const OverThePlan = meta.story({
    args: { onShow: fn() },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
