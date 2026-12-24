import { useState } from "react"
import preview from "../../../.storybook/preview"
import { EditableText } from "./editable-text"

const meta = preview.meta({
    component: EditableText,
    title: "Components/Editable text",
    tags: ["autodocs"],
    args: { "aria-label": "Title", value: "Work offline", onSave: () => {} },
    render: function Render(args) {
        const [value, setValue] = useState(args.value)
        return (
            <div className="flex w-96">
                <EditableText {...args} value={value} onSave={setValue} className="flex-1 px-1.5 py-1 text-ui" />
            </div>
        )
    },
})

export const Default = meta.story()

export const LongText = meta.story({
    args: {
        value: "Keep every scan, photo and signature on the phone until the server has confirmed that it has them",
    },
})

export const ReadOnly = meta.story({ args: { readOnly: true } })
