import { expect, fn, screen } from "storybook/test"
import preview from "../../../.storybook/preview"
import { INTERACTION_BUDGET_MS, p95ToFrameReady, typeInto } from "../../test/perf"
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

const confirmButton = () => screen.getByRole("button", { name: "Delete project" })

export const Empty = meta.story({
    play: async () => {
        await expect(await screen.findByLabelText(/Type .* to confirm/)).toHaveFocus()
        await expect(confirmButton()).toBeDisabled()
    },
})

export const Mismatch = meta.story({
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText(/Type .* to confirm/), "payment")
        await expect(confirmButton()).toBeDisabled()
    },
})

export const Matched = meta.story({
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText(/Type .* to confirm/), "  Payments ")
        await expect(confirmButton()).toBeEnabled()
        await userEvent.click(confirmButton())
        await expect(onConfirm).toHaveBeenCalledOnce()
    },
})

export const Pending = meta.story({
    args: { onConfirm: () => new Promise(() => undefined) },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText(/Type .* to confirm/), "Payments{Enter}")
        await expect(confirmButton()).toBeDisabled()
    },
})

export const LongPhrase = meta.story({
    args: { title: `Delete ${LONG_PHRASE}?`, phrase: LONG_PHRASE },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText(/Type .* to confirm/), LONG_PHRASE)
        await expect(confirmButton()).toBeEnabled()
    },
})

export const PerfTyping = meta.story({
    tags: ["perf", "!dev"],
    play: async () => {
        const input = await screen.findByLabelText<HTMLInputElement>(/Type .* to confirm/)
        const p95 = await p95ToFrameReady({ run: () => typeInto(input, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
