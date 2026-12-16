import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { TypeToConfirmDialog } from "./type-to-confirm-dialog"

const LONG_PHRASE = "A very long project name that keeps going well past the end of the line it starts on"

const onConfirm = fn(async () => undefined)

const meta = preview.meta({
    title: "Components/Type to confirm dialog",
    tags: ["autodocs"],
    component: TypeToConfirmDialog,
    args: {
        open: true,
        onOpenChange: fn(),
        title: "Delete Payments?",
        phrase: "Payments",
        confirmLabel: "Delete project",
        onConfirm,
        children: "Its issues, epics, pages and files are deleted for good. This cannot be undone.",
    },
    beforeEach: () => onConfirm.mockClear(),
})

export const Empty = meta.story({})

export const Mismatch = meta.story({})

export const Matched = meta.story({})

export const Pending = meta.story({
    args: { onConfirm: () => new Promise(() => undefined) },
})

export const LongPhrase = meta.story({
    args: { title: `Delete ${LONG_PHRASE}?`, phrase: LONG_PHRASE },
})

export const PerfTyping = meta.story({
    tags: ["perf", "!dev"],
})
