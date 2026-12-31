import { Button } from "@denrei/kit/components/ui/button"
import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { EpicPicker, type EpicPickerProps } from "./EpicPicker"
import type { EpicData } from "./epics-data"

const epic = (epic_id: string, title: string, hue: EpicData["hue"], state: EpicData["state"]): EpicData => ({
    epic_id,
    project_id: "p1",
    title,
    description: "",
    lead_id: null,
    start_date: null,
    target_date: null,
    hue,
    state,
    counted_issues: 0,
    completed_issues: 0,
    category_counts: { backlog: 0, unstarted: 0, started: 0, completed: 0, canceled: 0, duplicate: 0 },
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
})

const epics: EpicData[] = [
    epic("e1", "Offline sync", "blue", "in_progress"),
    epic("e2", "Payments v2", "green", "planned"),
    epic(
        "e3",
        "Onboarding redesign with a very long title that has to truncate in the picker row",
        "purple",
        "planned",
    ),
    epic("e4", "Launch site", "orange", "done"),
]

function Stateful(args: EpicPickerProps) {
    const [value, setValue] = useState(args.value)
    return (
        <EpicPicker
            {...args}
            value={value}
            onChange={(next) => {
                args.onChange(next)
                setValue(next)
            }}
        >
            <Button variant="outline">
                {epics.find((candidate) => candidate.epic_id === value)?.title ?? "No epic"}
            </Button>
        </EpicPicker>
    )
}

const meta = preview.meta({
    title: "Blocks/Issues/Epic picker",
    tags: ["autodocs"],
    component: EpicPicker,
    args: { value: "e2", epics, onChange: fn(), children: <button type="button">Epic</button> },
    parameters: { layout: "padded" },
    render: (args) => <Stateful {...args} />,
})

export const Default = meta.story({})

export const Open = meta.story({
    args: { open: true },
    parameters: { docs: { story: { inline: false, iframeHeight: "420px" } } },
})

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })

export const NoEpicSelected = meta.story({
    args: { open: true, value: null },
    parameters: { docs: { story: { inline: false, iframeHeight: "420px" } } },
})

export const PickNoEpic = meta.story({
    args: { open: true },
    parameters: { docs: { story: { inline: false, iframeHeight: "420px" } } },
})

export const Empty = meta.story({
    args: { open: true, epics: [], value: null },
    parameters: { docs: { story: { inline: false, iframeHeight: "200px" } } },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
})
