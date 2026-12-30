import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ReferenceList, type ReferenceListItem } from "./reference-list"

const screenshot = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="224" height="160"><rect width="224" height="160" fill="#6366f1"/></svg>')}`

const item = (reference_id: string, fields: Partial<ReferenceListItem>): ReferenceListItem => ({
    reference_id,
    name: "docs.stripe.com",
    kind: "link",
    summary: "",
    href: "https://docs.stripe.com/payments",
    ...fields,
})

const meta = preview.meta({
    title: "Components/Reference list",
    tags: ["autodocs"],
    component: ReferenceList,
    args: {
        label: "References",
        items: [
            item("r1", { name: "checkout-flow.png", kind: "image", summary: "The flow", href: screenshot }),
            item("r2", {}),
        ],
        onNameChange: fn(),
        onSummaryChange: fn(),
        onRemove: fn(),
    },
})

export const Default = meta.story({})

export const ReadOnly = meta.story({
    args: { onNameChange: undefined, onSummaryChange: undefined, onRemove: undefined },
})
