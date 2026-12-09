import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { copyToClipboard } from "@denrei/kit/lib/clipboard"
import { memo } from "react"

export type PageMenuProps = {
    url: string
    onRename: () => void
    onMoveTo: () => void
    onNewSubpage: () => void
    onTrash: () => void
}

export const PageMenu = memo(function PageMenu({ url, onRename, onMoveTo, onNewSubpage, onTrash }: PageMenuProps) {
    const getActions = (): RowMenuAction[] => [
        { id: "rename", label: "Rename", movesFocus: true, onSelect: onRename },
        { id: "subpage", label: "New subpage", onSelect: onNewSubpage },
        { id: "move", label: "Move to…", movesFocus: true, onSelect: onMoveTo },
        { id: "copy", label: "Copy link", onSelect: () => void copyToClipboard(url, "page link") },
        { type: "separator", id: "separator" },
        { id: "trash", label: "Move to trash", destructive: true, onSelect: onTrash },
    ]
    return <RowMenu getActions={getActions} label="Page actions" />
})
