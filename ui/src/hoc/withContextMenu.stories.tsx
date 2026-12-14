import type { ComponentProps } from "react"
import { expect, fn, screen, waitFor, within } from "storybook/test"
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

export const Default = meta.story({
    play: async ({ canvas, userEvent }) => {
        // GIVEN a row with a context menu
        // WHEN it is right-clicked and "Copy link" is chosen
        // THEN the item shows its shortcut and no icon, and onCopy runs
        await userEvent.pointer({ keys: "[MouseRight]", target: canvas.getByText("Right-click this row") })
        const item = await screen.findByRole("menuitem", { name: /Copy link/ })
        await expect(within(item).getByText("Y")).toBeVisible()
        await expect(
            screen
                .getAllByRole("menuitem")
                .flatMap((menuItem) => [...menuItem.querySelectorAll("svg:not(.lucide-check)")]),
        ).toHaveLength(0)
        await userEvent.click(item)
        await expect(onCopy).toHaveBeenCalled()
    },
})

export const MovesFocus = meta.story({
    play: async ({ canvas, userEvent }) => {
        // GIVEN an item that moves focus to an outside input
        // WHEN it is chosen
        // THEN the input keeps focus after the menu closes
        await userEvent.pointer({ keys: "[MouseRight]", target: canvas.getByText("Right-click this row") })
        await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }))
        await waitFor(() => expect(canvas.getByLabelText("Outside input")).toHaveFocus())
    },
})
