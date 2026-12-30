import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { AddFact } from "./AddFact"

const meta = preview.meta({
    title: "Blocks/Plans/Add fact",
    component: AddFact,
    args: { kind: "decision", onKindChange: fn(), onAdd: fn() },
})

export const Default = meta.story({})
