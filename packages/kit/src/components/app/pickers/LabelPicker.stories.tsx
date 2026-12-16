import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { Button } from "../../ui/button"
import { LabelPills } from "../pills"
import { type LabelOption, LabelPicker, type LabelPickerProps } from "./LabelPicker"

const labels: LabelOption[] = [
    { label_id: "l1", name: "Bug", hue: "red" },
    { label_id: "l2", name: "Feature", hue: "green" },
    { label_id: "l3", name: "Frontend", hue: "blue", group: "Area" },
    { label_id: "l4", name: "Backend", hue: "indigo", group: "Area" },
    { label_id: "l5", name: "Infrastructure and developer experience for every team", hue: "teal", group: "Area" },
    { label_id: "l6", name: "Needs design review", hue: "purple", group: "Stage" },
    { label_id: "l7", name: "Blocked by vendor", hue: "orange", group: "Stage" },
]

function Stateful(args: LabelPickerProps) {
    const [value, setValue] = useState(args.value)
    const selected = args.labels.filter((label) => value.includes(label.label_id))
    return (
        <LabelPicker
            {...args}
            value={value}
            onChange={(next) => {
                args.onChange(next)
                setValue(next)
            }}
        >
            <Button variant="outline" className="h-auto min-h-control max-w-xs py-1">
                {selected.length ? <LabelPills labels={selected} /> : "Add labels"}
            </Button>
        </LabelPicker>
    )
}

const meta = preview.meta({
    title: "Components/Label picker",
    tags: ["autodocs"],
    component: LabelPicker,
    args: { labels, value: ["l1"], onChange: fn(), children: <button type="button">Labels</button> },
    parameters: { layout: "padded" },
    render: (args) => <Stateful {...args} />,
})

export const Default = meta.story({})

export const Open = meta.story({
    args: { open: true, value: ["l1", "l3"] },
    parameters: { docs: { story: { inline: false, iframeHeight: "360px" } } },
})

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })

export const Search = meta.story({
    args: { open: true },
    parameters: { docs: { story: { inline: false, iframeHeight: "200px" } } },
})

export const NoMatch = meta.story({
    args: { open: true },
    parameters: { docs: { story: { inline: false, iframeHeight: "160px" } } },
})

export const Empty = meta.story({
    args: { open: true, labels: [], value: [] },
    parameters: { docs: { story: { inline: false, iframeHeight: "160px" } } },
})

export const EmptyDark = meta.story({ ...Empty.input, globals: { theme: "dark" } })

export const CreateFromQuery = meta.story({
    args: { open: true, onCreate: fn() },
    parameters: { docs: { story: { inline: false, iframeHeight: "200px" } } },
})

export const CreateFromQueryDark = meta.story({ ...CreateFromQuery.input, globals: { theme: "dark" } })

export const NoCreateForExistingName = meta.story({
    args: { open: true, onCreate: fn() },
    parameters: { docs: { story: { inline: false, iframeHeight: "200px" } } },
})
