import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { copyToClipboard } from "@denrei/kit/lib/clipboard"
import { memo } from "react"

export type PageMenuProps = {
    url: string
    isFullWidth: boolean
    isDuplicating: boolean
    onRename: () => void
    onMoveTo: () => void
    onNewSubpage: () => void
    onDuplicate: () => void
    onGoToPage: () => void
    onToggleFullWidth: () => void
    onTrash: () => void
}

export const PageMenu = memo(function PageMenu({
    url,
    isFullWidth,
    isDuplicating,
    onRename,
    onMoveTo,
    onNewSubpage,
    onDuplicate,
    onGoToPage,
    onToggleFullWidth,
    onTrash,
}: PageMenuProps) {
    const getActions = (): RowMenuAction[] => [
        { id: "rename", label: "Rename", movesFocus: true, onSelect: onRename },
        { id: "subpage", label: "New subpage", onSelect: onNewSubpage },
        {
            id: "duplicate",
            label: isDuplicating ? "Duplicating…" : "Duplicate",
            disabled: isDuplicating,
            onSelect: onDuplicate,
        },
        { id: "move", label: "Move to…", movesFocus: true, onSelect: onMoveTo },
        { id: "copy", label: "Copy link", onSelect: () => void copyToClipboard(url, "page link") },
        { id: "goto", label: "Go to page…", onSelect: onGoToPage },
        { id: "full-width", label: "Full width", checked: isFullWidth, onSelect: onToggleFullWidth },
        { type: "separator", id: "separator" },
        { id: "trash", label: "Move to trash", destructive: true, onSelect: onTrash },
    ]
    return <RowMenu getActions={getActions} label="Page actions" className="size-8" />
})
