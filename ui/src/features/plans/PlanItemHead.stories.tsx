import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PlanItemHead } from "./PlanItemHead"

const meta = preview.meta({
    title: "Blocks/Plans/Plan item head",
    component: PlanItemHead,
    args: {
        plan_item_id: "item-1",
        getCommands: () => ({ isFirst: false, isLast: false, move: fn(), remove: fn() }),
        className: "p-2 text-ui",
        children: "Focus this line for the item keys, or right-click it for the menu",
    },
})

export const Default = meta.story({})
