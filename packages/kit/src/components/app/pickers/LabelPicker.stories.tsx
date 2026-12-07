import { useState } from "react"
import { expect, fn, screen, waitFor, within } from "storybook/test"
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

export const Default = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        const trigger = canvas.getByRole("button", { name: "Bug" })
        await userEvent.click(trigger)
        await userEvent.keyboard("front")
        await userEvent.keyboard("{Enter}")
        await expect(args.onChange).toHaveBeenLastCalledWith(["l1", "l3"])
        await expect(trigger).toHaveAttribute("aria-expanded", "true")

        await userEvent.clear(screen.getByPlaceholderText("Add labels…"))
        await userEvent.keyboard("{Home} ")
        await expect(args.onChange).toHaveBeenLastCalledWith(["l3"])
        await expect(trigger).toHaveAttribute("aria-expanded", "true")

        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(trigger).toHaveAttribute("aria-expanded", "false"))
    },
})

export const Open = meta.story({
    args: { open: true, value: ["l1", "l3"] },
    parameters: { docs: { story: { inline: false, iframeHeight: "360px" } } },
    play: async () => {
        await waitFor(() => expect(screen.getByText("Area")).toBeVisible())
        await expect(screen.getByText("Stage")).toBeVisible()
        const frontend = screen.getByRole("option", { name: /Frontend/ })
        await expect(within(frontend).getByLabelText("Selected")).toBeVisible()
        await expect(within(screen.getByRole("option", { name: /Backend/ })).queryByLabelText("Selected")).toBeNull()
    },
})

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })

export const Search = meta.story({
    args: { open: true },
    parameters: { docs: { story: { inline: false, iframeHeight: "200px" } } },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByPlaceholderText("Add labels…"), "stage")
        await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(2))
    },
})

export const NoMatch = meta.story({
    args: { open: true },
    parameters: { docs: { story: { inline: false, iframeHeight: "160px" } } },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByPlaceholderText("Add labels…"), "zzz")
        await waitFor(() => expect(screen.getByText("No labels found")).toBeVisible())
    },
})

export const Empty = meta.story({
    args: { open: true, labels: [], value: [] },
    parameters: { docs: { story: { inline: false, iframeHeight: "160px" } } },
    play: async () => {
        await waitFor(() => expect(screen.getByText("No labels found")).toBeVisible())
    },
})

export const EmptyDark = meta.story({ ...Empty.input, globals: { theme: "dark" } })

export const CreateFromQuery = meta.story({
    args: { open: true, onCreate: fn() },
    parameters: { docs: { story: { inline: false, iframeHeight: "200px" } } },
    play: async ({ args, userEvent }) => {
        // GIVEN the label picker with onCreate WHEN "Urgent" is typed and no label matches THEN `Create "Urgent"` is the active option, and Enter calls onCreate("Urgent")
        await userEvent.type(await screen.findByPlaceholderText("Add labels…"), "Urgent")
        const create = await screen.findByRole("option", { name: 'Create "Urgent"' })
        await waitFor(() => expect(create).toHaveAttribute("aria-selected", "true"))
        await userEvent.keyboard("{Enter}")
        await expect(args.onCreate).toHaveBeenCalledWith("Urgent")
    },
})

export const CreateFromQueryDark = meta.story({ ...CreateFromQuery.input, globals: { theme: "dark" } })

export const NoCreateForExistingName = meta.story({
    args: { open: true, onCreate: fn() },
    parameters: { docs: { story: { inline: false, iframeHeight: "200px" } } },
    play: async ({ userEvent }) => {
        // GIVEN a query that matches an existing label case-insensitively ("bug" vs "Bug") THEN no Create option shows
        await userEvent.type(await screen.findByPlaceholderText("Add labels…"), "bug")
        await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1))
        await expect(screen.queryByRole("option", { name: /Create/ })).toBeNull()
    },
})
