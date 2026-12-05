import { expect, fn, waitFor, within } from "storybook/test"
import { Button } from "@/components/ui/button"
import { INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "@/test/perf"
import preview from "../../../.storybook/preview"
import { ConfirmDialog } from "./confirm-dialog"

const onConfirm = fn()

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
    play: async () => {
        const dialog = await within(document.body).findByRole("alertdialog")
        await waitFor(() => expect(dialog).toBeVisible())
    },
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

export const ConfirmsAndCloses = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Disable member" }))
        const dialog = await within(document.body).findByRole("alertdialog")
        await userEvent.click(within(dialog).getByRole("button", { name: "Disable member" }))
        await expect(onConfirm).toHaveBeenCalled()
        await waitFor(() => expect(within(document.body).queryByRole("alertdialog")).toBeNull())
    },
})

export const CancelKeepsMember = meta.story({
    play: async ({ canvas, userEvent }) => {
        onConfirm.mockClear()
        await userEvent.click(canvas.getByRole("button", { name: "Disable member" }))
        await userEvent.click(await within(document.body).findByRole("button", { name: "Cancel" }))
        await expect(onConfirm).not.toHaveBeenCalled()
    },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Disable member" })
        const p95 = await p95ToFrameReady({
            prepare: () => {
                const cancel = within(document.body).queryByRole("button", { name: "Cancel" })
                if (cancel) press(cancel)
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
