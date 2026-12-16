import type { ComponentProps } from "react"
import { fn } from "storybook/test"
import preview from "../../.storybook/preview"
import { type ContextMenuAction, withContextMenu } from "./withContextMenu"

const onCopy = fn()

type SampleRowProps = ComponentProps<"div"> & { title: string }

function SampleRow({ title, ...domProps }: SampleRowProps) {
    return (
        <>
            <div {...domProps} className="w-72 rounded-md border px-3 py-2 text-ui">
                {title}
            </div>
            <input id="outside-input" aria-label="Outside input" />
        </>
    )
}

const actions: ContextMenuAction[] = [
    { id: "copy", label: "Copy link", shortcut: "Y", onSelect: onCopy },
    { id: "current", label: "Current choice", checked: true, onSelect: fn() },
    {
        id: "rename",
        label: "Rename",
        movesFocus: true,
        onSelect: () => setTimeout(() => document.getElementById("outside-input")?.focus()),
    },
    { type: "separator", id: "separator" },
    { id: "delete", label: "Delete", destructive: true, onSelect: fn() },
]

const SampleRowWithMenu = withContextMenu(SampleRow, () => actions)

/** Right-click menu added around a row component, built only while open. */
const meta = preview.meta({
    title: "Components/Context menu",
    tags: ["autodocs"],
    component: SampleRowWithMenu,
    args: { title: "Right-click this row" },
})

export const Default = meta.story({})

export const MovesFocus = meta.story({})
