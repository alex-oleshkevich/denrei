import { CopyIcon, TrashIcon } from "lucide-react"
import { fn } from "storybook/test"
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

export const Default = meta.story({})

/** Below 768 px a long press opens the menu as a bottom sheet with 44 px rows. */
export const OpenMobile = meta.story({
    args: { defaultOpen: true },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
