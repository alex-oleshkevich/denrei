import preview from "../../../.storybook/preview"
import { Textarea } from "./textarea"

const meta = preview.meta({
    component: Textarea,
    title: "Primitives/Textarea",
    tags: ["autodocs"],
    args: { "aria-label": "Description", placeholder: "Description" },
})

export const Default = meta.story()

export const Disabled = meta.story({ args: { disabled: true, defaultValue: "Read only" } })
