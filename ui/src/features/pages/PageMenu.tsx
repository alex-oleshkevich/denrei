import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { copyToClipboard } from "@denrei/kit/lib/clipboard"
import { memo } from "react"

export type PageMenuProps = {
    url: string
    isIndex: boolean
    onRename: () => void
    onMoveTo: () => void
    onTrash: () => void
}

export const PageMenu = memo(function PageMenu({ url, isIndex, onRename, onMoveTo, onTrash }: PageMenuProps) {
    const getActions = (): RowMenuAction[] => [
        { id: "rename", label: "Rename", movesFocus: true, onSelect: onRename },
        ...(isIndex ? [] : [{ id: "move", label: "Move to…", movesFocus: true, onSelect: onMoveTo }]),
        { id: "copy", label: "Copy link", onSelect: () => void copyToClipboard(url, "page link") },
        ...(isIndex
            ? []
            : [
                  { type: "separator" as const, id: "separator" },
                  { id: "trash", label: "Move to trash", destructive: true, onSelect: onTrash },
              ]),
    ]
    return <RowMenu getActions={getActions} label="Page actions" />
})
