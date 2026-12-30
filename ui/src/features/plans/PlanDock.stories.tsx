import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PlanDock } from "./PlanDock"

const meta = preview.meta({
    title: "Blocks/Plans/Plan dock",
    component: PlanDock,
    args: { blocker: undefined, onOpenChat: fn(), onCreate: fn() },
    parameters: { layout: "fullscreen" },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const Default = meta.story({})

export const NothingToCreate = meta.story({ args: { blocker: "Add an issue first." } })
