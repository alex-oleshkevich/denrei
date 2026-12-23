import type { LoopPickerKind } from "@/commands"
import { createPickerStore } from "@/features/issues"
import preview from "../../../.storybook/preview"
import { LoopOverview } from "./LoopOverview"
import { loopBlockArgs, mockLoopPreview, sampleLoops, withLoopQueries } from "./loops-sample"

const [, releaseNotes, , draft, billing] = sampleLoops

const meta = preview.meta({
    title: "Blocks/Loops/Loop overview",
    component: LoopOverview,
    parameters: { bare: true },
    args: { ...loopBlockArgs, pickers: createPickerStore<LoopPickerKind>() },
    decorators: [withLoopQueries("flex h-[720px] flex-col")],
    beforeEach({ msw }) {
        msw.use(mockLoopPreview())
    },
})

export const Default = meta.story({})

export const Draft = meta.story({ args: { loop: draft } })

export const LastRunFailed = meta.story({ args: { loop: releaseNotes } })

export const FieldErrors = meta.story({
    args: {
        loop: draft,
        errors: { title: "Use at most 256 characters.", instructions: "Write the instructions." },
    },
})

export const LongContent = meta.story({ args: { loop: billing } })
