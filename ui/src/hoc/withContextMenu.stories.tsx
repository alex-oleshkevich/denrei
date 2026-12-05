import { Copy, Trash2 } from "lucide-react"
import type { ComponentProps } from "react"
import { expect, fn, screen } from "storybook/test"
import preview from "../../.storybook/preview"
import { type ContextMenuAction, withContextMenu } from "./withContextMenu"

const onCopy = fn()

type SampleRowProps = ComponentProps<"div"> & { title: string }

function SampleRow({ title, ...domProps }: SampleRowProps) {
    return (
        <div {...domProps} className="w-72 rounded-md border px-3 py-2 text-ui">
            {title}
        </div>
    )
}

const actions: ContextMenuAction[] = [
    { id: "copy", label: "Copy link", icon: <Copy />, onSelect: onCopy },
    { id: "current", label: "Current choice", checked: true, onSelect: fn() },
    {
        id: "locked",
        label: "Archive",
        disabled: true,
        disabledReason: "Only owners can archive",
        onSelect: fn(),
    },
    { type: "separator", id: "separator" },
    { id: "delete", label: "Delete", icon: <Trash2 />, destructive: true, onSelect: fn() },
]

const SampleRowWithMenu = withContextMenu(SampleRow, () => actions)

/** Right-click menu added around a row component, built only while open. */
const meta = preview.meta({
    title: "Components/Context menu",
    tags: ["autodocs"],
    component: SampleRowWithMenu,
    args: { title: "Right-click this row" },
})

export const Default = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.pointer({ keys: "[MouseRight]", target: canvas.getByText("Right-click this row") })
        await userEvent.click(await screen.findByRole("menuitem", { name: "Copy link" }))
        await expect(onCopy).toHaveBeenCalled()
    },
})
