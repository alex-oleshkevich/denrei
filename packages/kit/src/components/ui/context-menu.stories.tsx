import { CopyIcon, TrashIcon } from "lucide-react"
import { expect, fn, screen } from "storybook/test"
import preview from "../../../.storybook/preview"
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuSeparator,
    ContextMenuTrigger,
} from "./context-menu"

const onCopy = fn()

const meta = preview.meta({
    title: "Primitives/Context menu",
    tags: ["autodocs"],
    component: ContextMenu,
    render: (args) => (
        <ContextMenu {...args}>
            <ContextMenuTrigger className="grid h-32 w-64 place-items-center rounded-md border border-dashed text-ui">
                Right-click here
            </ContextMenuTrigger>
            <ContextMenuContent>
                <ContextMenuItem onClick={onCopy}>
                    <CopyIcon /> Copy link
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem variant="destructive">
                    <TrashIcon /> Delete
                </ContextMenuItem>
            </ContextMenuContent>
        </ContextMenu>
    ),
})

export const Default = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.pointer({ keys: "[MouseRight]", target: canvas.getByText("Right-click here") })
        await userEvent.click(await screen.findByRole("menuitem", { name: "Copy link" }))
        await expect(onCopy).toHaveBeenCalled()
    },
})
