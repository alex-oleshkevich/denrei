import { Check, MoreHorizontal } from "lucide-react"
import { memo, type ReactNode, useState } from "react"
import { Button } from "@/components/ui/button"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

export type RowMenuAction =
    | { type: "separator"; id: string }
    | { type: "submenu"; id: string; label: string; icon?: ReactNode; items: readonly RowMenuAction[] }
    | {
          type?: "item"
          id: string
          label: string
          icon?: ReactNode
          destructive?: boolean
          disabled?: boolean
          /** Marks the current choice, e.g. a member's present role. */
          checked?: boolean
          onSelect: () => void
      }

type ActionItemsProps = { actions: readonly RowMenuAction[] }

function ActionItems({ actions }: ActionItemsProps) {
    return actions.map((action) => {
        if (action.type === "separator") return <DropdownMenuSeparator key={action.id} />
        if (action.type === "submenu") {
            return (
                <DropdownMenuSub key={action.id}>
                    <DropdownMenuSubTrigger>
                        {action.icon && <span className="grid size-4 place-items-center">{action.icon}</span>}
                        <span className="truncate">{action.label}</span>
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="max-h-80">
                        <ActionItems actions={action.items} />
                    </DropdownMenuSubContent>
                </DropdownMenuSub>
            )
        }
        return (
            <DropdownMenuItem
                key={action.id}
                variant={action.destructive ? "destructive" : "default"}
                disabled={action.disabled}
                onClick={action.onSelect}
            >
                {action.icon && <span className="grid size-4 place-items-center">{action.icon}</span>}
                <span className="truncate">{action.label}</span>
                {action.checked && <Check className="ml-auto" />}
            </DropdownMenuItem>
        )
    })
}

export type RowMenuProps = {
    /** Built only while the menu is open, so rows pay nothing until clicked. */
    getActions: () => readonly RowMenuAction[]
    /** Accessible name of the "···" button. */
    label?: string
}

/** "···" menu at the end of a row. */
export const RowMenu = memo(function RowMenu({ getActions, label = "More actions" }: RowMenuProps) {
    const [open, setOpen] = useState(false)

    return (
        <DropdownMenu open={open} onOpenChange={setOpen}>
            <DropdownMenuTrigger
                render={
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={label}
                        title={label}
                        className="size-control text-fg-tertiary hover:bg-band hover:text-fg-primary aria-expanded:bg-band aria-expanded:text-fg-primary"
                    />
                }
            >
                <MoreHorizontal />
            </DropdownMenuTrigger>
            {open && (
                <DropdownMenuContent align="end" className="w-auto min-w-56 max-w-80">
                    <ActionItems actions={getActions()} />
                </DropdownMenuContent>
            )}
        </DropdownMenu>
    )
})
