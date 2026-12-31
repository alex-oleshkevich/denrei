import preview from "../../../.storybook/preview"
import { PlanStatus } from "./PlanStatus"

const meta = preview.meta({
    title: "Blocks/Plans/Plan status",
    component: PlanStatus,
    tags: ["autodocs"],
    args: { isCreated: false },
})

export const Draft = meta.story({})

export const Created = meta.story({ args: { isCreated: true } })
