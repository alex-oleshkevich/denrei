import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { ConfirmDialog } from "./confirm-dialog"

const onConfirm = fn()

const LONG_NAME = "k".repeat(300)

const disableMemberArgs = {
    title: "Disable Avery Chen?",
    description:
        "Avery loses access to this workspace. Their issues and comments stay, and the name shows '(deleted)'.",
    confirmLabel: "Disable member",
    onConfirm,
}

const meta = preview.meta({
    title: "Components/Confirm dialog",
    tags: ["autodocs"],
    component: ConfirmDialog,
    args: {
        ...disableMemberArgs,
        children: <Button variant="outline">Disable member</Button>,
    },
})

export const Open = meta.story({
    args: { open: true, children: undefined },
})

export const Closed = meta.story()

export const DefaultTone = meta.story({
    args: { open: true, children: undefined, tone: "default", title: "Change role?", confirmLabel: "Change role" },
})

export const LongContent = meta.story({
    args: {
        open: true,
        children: undefined,
        title: "Disable Alexandria Montgomery-Featherstonehaugh-Wellington of the Platform Reliability Team?",
        description:
            "Alexandria loses access to every project in this workspace, including the 214 issues assigned to her. Her open issues stay assigned until someone reassigns them, and her name shows '(deleted)' everywhere it appears.",
    },
})

export const LongName = meta.story({
    args: {
        open: true,
        children: undefined,
        title: `Revoke ${LONG_NAME}?`,
        description: `${LONG_NAME} stops working at once. This can't be undone.`,
        confirmLabel: "Revoke",
    },
})

export const ConfirmsAndCloses = meta.story({})

export const CancelKeepsMember = meta.story({})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
})
