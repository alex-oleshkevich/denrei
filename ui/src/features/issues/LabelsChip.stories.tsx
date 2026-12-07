import { expect, fn, screen } from "storybook/test"
import { sampleLabels } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { LabelsChip } from "./LabelsChip"
import { offeredLabels } from "./labels-data"

const MOB = "01900000-0000-7000-8000-0000000000b2"
const offered = offeredLabels(sampleLabels, MOB)

const meta = preview.meta({
    title: "Blocks/Issues/Labels chip",
    component: LabelsChip,
    args: { labels: offered, picked: [], onChange: fn() },
})

export const Empty = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Labels" }))
        await userEvent.click(await screen.findByRole("option", { name: "Bug" }))
        await expect(args.onChange).toHaveBeenCalledWith([offered[0]?.label_id])
    },
})

export const Picked = meta.story({
    args: { picked: offered.slice(0, 2) },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Bug Performance" })).toBeVisible()
    },
})

export const PickedDark = meta.story({ ...Picked.input, globals: { theme: "dark" } })
