import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { copyToClipboard } from "@denrei/kit/lib/clipboard"
import { memo } from "react"

export type PageMenuProps = {
    url: string
    onRename: () => void
    onMoveTo: () => void
    onNewSubpage: () => void
    onGoToPage: () => void
    onTrash: () => void
}

export const PageMenu = memo(function PageMenu({
    url,
    onRename,
    onMoveTo,
    onNewSubpage,
    onGoToPage,
    onTrash,
}: PageMenuProps) {
    const getActions = (): RowMenuAction[] => [
        { id: "rename", label: "Rename", movesFocus: true, onSelect: onRename },
        { id: "subpage", label: "New subpage", onSelect: onNewSubpage },
        { id: "move", label: "Move to…", movesFocus: true, onSelect: onMoveTo },
        { id: "copy", label: "Copy link", onSelect: () => void copyToClipboard(url, "page link") },
        { id: "goto", label: "Go to page…", onSelect: onGoToPage },
        { type: "separator", id: "separator" },
        { id: "trash", label: "Move to trash", destructive: true, onSelect: onTrash },
    ]
    return <RowMenu getActions={getActions} label="Page actions" className="size-8" />
})
