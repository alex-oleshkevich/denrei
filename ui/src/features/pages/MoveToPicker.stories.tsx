import { Button } from "@denrei/kit/components/ui/button"
import { closeWithEscape, OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { MoveToPicker, type MoveToPickerProps } from "./MoveToPicker"
import { sampleHomes } from "./pages-sample"

function Stateful(args: MoveToPickerProps) {
    const [value, setValue] = useState(args.value)
    return (
        <MoveToPicker
            {...args}
            value={value}
            onChange={(next) => {
                args.onChange(next)
                setValue(next)
            }}
        >
            <Button variant="outline">Move to…</Button>
        </MoveToPicker>
    )
}

const meta = preview.meta({
    title: "Blocks/Pages/MoveToPicker",
    component: MoveToPicker,
    args: { homes: sampleHomes, value: "p1", onChange: fn(), children: <button type="button">Move to…</button> },
    parameters: { layout: "padded" },
    render: (args) => <Stateful {...args} />,
})

export const Default = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Move to…" }))
        await expect(await screen.findByRole("option", { name: "Wiki" })).toBeInTheDocument()
        await expect(screen.getByRole("option", { name: "Mobile app Selected" })).toBeInTheDocument()
    },
})

export const MoveToWiki = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Move to…" }))
        await userEvent.click(await screen.findByRole("option", { name: "Wiki" }))
        await expect(args.onChange).toHaveBeenCalledWith(null)
    },
})

export const MoveToProject = meta.story({
    args: { value: null },
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Move to…" }))
        await userEvent.click(await screen.findByRole("option", { name: "Payments" }))
        await expect(args.onChange).toHaveBeenCalledWith("p2")
    },
})

export const SameHomeChangesNothing = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Move to…" }))
        await userEvent.click(await screen.findByRole("option", { name: /Mobile app/ }))
        await waitFor(() =>
            expect(canvas.getByRole("button", { name: "Move to…" })).toHaveAttribute("aria-expanded", "false"),
        )
        await expect(args.onChange).not.toHaveBeenCalled()
    },
})

export const NoMatch = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Move to…" }))
        await userEvent.type(await screen.findByPlaceholderText("Move to…"), "zzz")
        await waitFor(() => expect(screen.getByText("No homes found")).toBeVisible())
    },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Move to…" })
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape("[data-slot=popover-content]"),
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})

export const Dark = meta.story({
    globals: { theme: "dark" },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Move to…" }))
        await expect(await screen.findByRole("option", { name: "Wiki" })).toBeInTheDocument()
    },
})
