import preview from "../../../.storybook/preview"
import { FieldNote } from "./auth-fields"

const meta = preview.meta({
    component: FieldNote,
    title: "Components/Field note",
    tags: ["autodocs"],
    args: { id: "field-note" },
    decorators: [
        (Story) => (
            <div className="max-w-sm">
                <Story />
            </div>
        ),
    ],
})

export const Hint = meta.story({ args: { hint: "We email you a link." } })

export const WithError = meta.story({ args: { error: "Name is required" } })

export const ErrorOverHint = meta.story({ args: { hint: "We email you a link.", error: "Enter a valid email" } })
