import preview from "../../../.storybook/preview"
import { CopyButton } from "./copy-button"

const meta = preview.meta({
    title: "Components/Copy button",
    tags: ["autodocs"],
    component: CopyButton,
    args: { text: "PAY-12", what: "ID" },
})

export const Default = meta.story({})

export const CustomLabel = meta.story({ args: { what: "link", label: "Copy link" } })
