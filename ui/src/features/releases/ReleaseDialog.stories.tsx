import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ReleaseDialog } from "./ReleaseDialog"
import { LONG_TEXT, longIssueRef, sampleReasons } from "./releases-sample"

const meta = preview.meta({
    title: "Blocks/Releases/Release dialog",
    component: ReleaseDialog,
    args: { release: { version: "3.2", name: "December" }, reasons: [], onOpenChange: fn(), onRelease: fn() },
})

export const Ready = meta.story({})
export const NotReady = meta.story({ args: { reasons: sampleReasons } })
export const Releasing = meta.story({ args: { isPending: true } })
export const ErrorState = meta.story({
    name: "Error",
    args: { error: "The release date can be at most one day after today." },
})
export const LongContent = meta.story({
    args: {
        release: { version: "2026.12.20-rc.12", name: LONG_TEXT },
        reasons: [...sampleReasons, { kind: "open_epic", epic_id: "e9", title: LONG_TEXT, issues: [longIssueRef] }],
    },
})
export const Dark = meta.story({ args: { reasons: sampleReasons }, globals: { theme: "dark" } })
export const Mobile = meta.story({
    args: { reasons: sampleReasons },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
