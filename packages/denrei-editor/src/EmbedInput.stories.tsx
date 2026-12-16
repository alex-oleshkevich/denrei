import { fn } from "storybook/test"
import preview from "../.storybook/preview"
import { EmbedInput } from "./EmbedInput"

const meta = preview.meta({
    title: "Components/Embed input",
    tags: ["autodocs"],
    component: EmbedInput,
    args: { onSubmit: fn(), onCancel: fn() },
    decorators: [
        (Story) => (
            <div className="max-w-xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const Unsupported = meta.story({})

export const Cancel = meta.story({})
