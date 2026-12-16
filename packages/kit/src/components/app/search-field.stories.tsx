import { useState } from "react"
import preview from "../../../.storybook/preview"
import { SearchField } from "./search-field"

const meta = preview.meta({
    component: SearchField,
    title: "Components/Search field",
    tags: ["autodocs"],
    args: { label: "Search settings", placeholder: "Search…", value: "", onValueChange: () => {} },
    render: function Render(args) {
        const [value, setValue] = useState(args.value)
        return (
            <div className="w-72">
                <SearchField {...args} value={value} onValueChange={setValue} />
            </div>
        )
    },
})

export const Default = meta.story()

export const Filled = meta.story({
    args: { value: "members" },
})

export const PerfTyping = meta.story({
    tags: ["perf", "!dev"],
})
