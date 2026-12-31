import { ArrowUpDown } from "lucide-react"
import { useState } from "react"
import preview from "../../../../.storybook/preview"
import { OptionSelect, type SelectOption } from "./select"

const options: SelectOption<string>[] = [
    { value: "all", label: "All" },
    { value: "active", label: "Active" },
    { value: "backlog", label: "Backlog" },
]

const longOptions: SelectOption<string>[] = Array.from({ length: 24 }, (_, index) => ({
    value: `option-${index}`,
    label: `Option number ${index + 1} with a label long enough to be cut off by the trigger`,
}))

const manyOptions: SelectOption<string>[] = Array.from({ length: 400 }, (_, index) => ({
    value: `zone-${index}`,
    label: `Zone ${index + 1}`,
}))

function Controlled({ options: items, ...props }: Partial<Parameters<typeof OptionSelect<string>>[0]>) {
    const [value, setValue] = useState(props.value ?? (items ?? options)[0]?.value ?? "")
    return <OptionSelect label="Status" {...props} options={items ?? options} value={value} onChange={setValue} />
}

const meta = preview.meta({
    title: "Components/Option select",
    tags: ["autodocs"],
    component: OptionSelect<string>,
    args: { label: "Status", options, value: "all", onChange: () => undefined },
    render: (args) => (
        <div className="h-72 w-64">
            <Controlled {...args} />
        </div>
    ),
})

export const Closed = meta.story()

export const Open = meta.story({})

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })

export const Keyboard = meta.story({})

export const LongOptions = meta.story({
    args: { options: longOptions, value: longOptions[0]?.value },
})

/** Over 50 options: it shows 50 from just before the current one, or the first 50 matches of the search. */
export const ManyOptions = meta.story({
    args: { label: "Zone", options: manyOptions, value: manyOptions[380]?.value },
})

export const Disabled = meta.story({
    args: { disabled: true },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
})

const describedOptions: SelectOption<string>[] = [
    { value: "admin", label: "Admin", description: "Manage members, billing and settings" },
    { value: "member", label: "Member", description: "Full access to projects" },
]

export const WithDescriptions = meta.story({
    args: { label: "Role", options: describedOptions, value: "member" },
})

export const CustomValue = meta.story({
    args: { label: "Model", allowCustom: true, value: "my-own-model" },
})

export const CustomEmpty = meta.story({
    args: {
        label: "Model",
        allowCustom: true,
        options: [],
        value: "",
        placeholder: "Choose a model",
        emptyText: "No models. Type a model ID.",
    },
})

export const IconTrigger = meta.story({
    args: { icon: <ArrowUpDown /> },
})
