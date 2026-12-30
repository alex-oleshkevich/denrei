import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { LateFixDialog } from "./LateFixDialog"
import { LONG_TEXT } from "./releases-sample"

const meta = preview.meta({
    title: "Blocks/Releases/Late fix dialog",
    component: LateFixDialog,
    args: {
        issue: { issue_key: "MOB-6", title: "Webhook retries should back off exponentially" },
        releaseLabel: "3.2 · December",
        statusName: "Staging",
        onAdd: fn(),
        onClose: fn(),
    },
})

export const Default = meta.story({})
export const WithSubIssues = meta.story({ args: { hasOpenSubIssues: true } })
export const NewIssue = meta.story({ args: { issue: { title: "Crash on start" } } })
export const Saving = meta.story({ args: { isSaving: true } })
export const Failed = meta.story({
    args: { error: "Could not reach the server. Check your connection and try again." },
})
export const LongContent = meta.story({
    args: { issue: { issue_key: "MOB-301", title: LONG_TEXT }, releaseLabel: `2026.12.20-rc.12 · ${LONG_TEXT}` },
})
