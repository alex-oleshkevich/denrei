import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ReleaseDialog } from "./ReleaseDialog"
import { LONG_NAME, sampleNotReadyReasons } from "./releases-sample"

const meta = preview.meta({
    title: "Blocks/Releases/Release dialog",
    component: ReleaseDialog,
    args: {
        open: true,
        onOpenChange: fn(),
        version: "3.2",
        name: "December",
        readiness: { reasons: [] },
        onConfirm: fn(),
    },
})

export const Ready = meta.story({})
export const NotReady = meta.story({
    args: { readiness: { reasons: sampleNotReadyReasons, past_target_date: "2026-12-01" } },
})
export const Empty = meta.story({ args: { readiness: { reasons: [{ kind: "no_issues" }] } } })
export const Loading = meta.story({ args: { isSubmitting: true } })
export const ErrorState = meta.story({ args: { error: "Could not release version. Try again." } })
export const LongContent = meta.story({
    args: {
        version: "2026.12.20-rc.12",
        name: LONG_NAME,
        readiness: {
            reasons: [...sampleNotReadyReasons, { kind: "open_issue", key: "MOB-301", title: LONG_NAME }],
        },
    },
})
export const Dark = meta.story({ ...NotReady.input, globals: { theme: "dark" } })
