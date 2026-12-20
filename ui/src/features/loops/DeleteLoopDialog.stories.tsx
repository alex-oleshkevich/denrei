import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { DeleteLoopDialog } from "./DeleteLoopDialog"

const meta = preview.meta({
    title: "Blocks/Loops/Delete loop dialog",
    component: DeleteLoopDialog,
    args: { title: "Triage new bugs", open: true, onOpenChange: fn(), onConfirm: fn() },
})

export const Open = meta.story({})

export const LongTitle = meta.story({
    args: { title: "Summarize every billing dispute opened this month for the finance review on Friday" },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
