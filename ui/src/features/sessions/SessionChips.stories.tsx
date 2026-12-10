import { OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import { sampleAgentChoices } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { ChoiceChip, type ChoiceChipProps } from "./SessionChips"

const laptop = sampleAgentChoices[0]?.runners[0]

function Stateful({ value, onChange, ...rest }: ChoiceChipProps) {
    const [current, setCurrent] = useState(value)
    return (
        <div className="flex items-center gap-2">
            <ChoiceChip
                {...rest}
                value={current}
                onChange={(next) => {
                    onChange(next)
                    setCurrent(next)
                }}
            />
        </div>
    )
}

const meta = preview.meta({
    title: "Blocks/Sessions/SessionChips",
    component: ChoiceChip,
    tags: ["autodocs"],
    render: (args) => <Stateful {...args} />,
    args: {
        title: "Model",
        defaultLabel: "Default model",
        choices: laptop?.models ?? [],
        value: "opus-4.5",
        onChange: fn(),
    },
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "opus-4.5" })).toBeEnabled()
    },
})

export const DefaultChosen = meta.story({
    args: { value: null },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Default model" })).toBeEnabled()
    },
})

export const Disabled = meta.story({
    args: { disabled: true },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "opus-4.5" })).toBeDisabled()
    },
})

export const NoDefault = meta.story({
    args: { title: "Runner", defaultLabel: null, value: "laptop", choices: [{ id: "laptop", name: "laptop" }] },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "laptop" })).toBeEnabled()
    },
})

export const PickerOpen = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "opus-4.5" }))
        await userEvent.click(await screen.findByRole("option", { name: "sonnet-4.5" }))
        await expect(args.onChange).toHaveBeenCalledWith("sonnet-4.5")
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const PerfOpenPicker = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "opus-4.5" })
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                if (!screen.queryByPlaceholderText("Model")) return
                press(trigger)
                await waitFor(() => expect(screen.queryByPlaceholderText("Model")).toBeNull())
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})
