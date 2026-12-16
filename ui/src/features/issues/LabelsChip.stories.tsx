import { fn } from "storybook/test"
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

export const Empty = meta.story({})

export const Picked = meta.story({
    args: { picked: offered.slice(0, 2) },
})

export const PickedDark = meta.story({ ...Picked.input, globals: { theme: "dark" } })
