import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { RadioList } from "./radio-list"

const meta = preview.meta({
    title: "Components/Radio list",
    component: RadioList,
    tags: ["autodocs"],
    args: {
        label: "Visibility",
        value: "team",
        options: [
            { value: "team", label: "Team", description: "Only members of the team" },
            { value: "everyone", label: "Everyone", description: "All members of the workspace" },
        ],
        onChange: fn(),
    },
    render: function Stateful(args) {
        const [value, setValue] = useState(args.value)
        return <RadioList {...args} value={value} onChange={setValue} />
    },
})

export const Default = meta.story({})
export const WithoutDescriptions = meta.story({
    args: {
        options: [
            { value: "team", label: "Team" },
            { value: "everyone", label: "Everyone" },
        ],
    },
})
