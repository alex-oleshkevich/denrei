import { FileText, TextSelect } from "lucide-react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { RemovableChips } from "./removable-chips"

const meta = preview.meta({
    title: "Components/Removable chips",
    tags: ["autodocs"],
    component: RemovableChips,
    args: {
        "aria-label": "The message is about",
        onRemove: fn(),
        chips: [
            { id: "page", label: "Release checklist", icon: <FileText /> },
            { id: "selection", label: "“You should probably make sure that…”", icon: <TextSelect /> },
        ],
    },
})

export const Default = meta.story({})

export const WithoutIcons = meta.story({ args: { chips: [{ id: "frame", label: "Sign-in screen" }] } })

export const LongLabel = meta.story({
    args: { chips: [{ id: "page", label: "How we release the server, the runner and the desktop apps ".repeat(3) }] },
})

export const Empty = meta.story({ args: { chips: [] } })

export const Phone = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
