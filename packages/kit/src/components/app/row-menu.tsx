import { Check, MoreHorizontal } from "lucide-react"
import { type FocusEventHandler, memo, type ReactElement, type ReactNode, useRef } from "react"
import { flushSync } from "react-dom"
import { cn } from "../../lib/utils"
import { Button } from "../ui/button"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from "../ui/dropdown-menu"
import { isFocusInMenu, useSheetMenu } from "../ui/mobile-sheet"

export type RowMenuAction =
    | { type: "separator"; id: string }
    | { type: "link"; id: string; label: string; render: ReactElement }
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
          /** The action focuses a field of its own, so focus does not return to the "···" button. */
          movesFocus?: boolean
          shortcut?: ReactNode
          onSelect: () => void
      }

type RowMenuItemsProps = {
    actions: readonly RowMenuAction[]
    /** The menu is sliding away, so its rows no longer act: a second Enter would run the action twice. */
    isClosing?: boolean
    onChoose: (movesFocus: boolean) => void
}

export function RowMenuItems({ actions, isClosing, onChoose }: RowMenuItemsProps) {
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
                        <RowMenuItems actions={action.items} isClosing={isClosing} onChoose={onChoose} />
                    </DropdownMenuSubContent>
                </DropdownMenuSub>
            )
        }
        if (action.type === "link") {
            return (
                <DropdownMenuItem key={action.id} render={action.render}>
                    <span className="truncate">{action.label}</span>
                </DropdownMenuItem>
            )
        }
        return (
            <DropdownMenuItem
                key={action.id}
                variant={action.destructive ? "destructive" : "default"}
                disabled={action.disabled}
                onClick={() => {
                    if (isClosing) return
                    onChoose(Boolean(action.movesFocus))
                    action.onSelect()
                }}
            >
                {action.icon && <span className="grid size-4 place-items-center">{action.icon}</span>}
                <span className="truncate">{action.label}</span>
                {action.shortcut && <DropdownMenuShortcut>{action.shortcut}</DropdownMenuShortcut>}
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
    /** The tooltip, and the title of the sheet on phones. The label when left out. */
    title?: string
    className?: string
    /** Shown on the button instead of the three dots. */
    children?: ReactNode
    onFocus?: FocusEventHandler<HTMLButtonElement>
    onBlur?: FocusEventHandler<HTMLButtonElement>
}

/** "···" menu at the end of a row. */
export const RowMenu = memo(function RowMenu({
    getActions,
    label = "More actions",
    title = label,
    className,
    children = <MoreHorizontal />,
    onFocus,
    onBlur,
}: RowMenuProps) {
    const menu = useSheetMenu()
    const actionMovedFocus = useRef(false)
    const trigger = useRef<HTMLButtonElement>(null)

    const handle = {
        openChange(next: boolean) {
            if (next) actionMovedFocus.current = false
            menu.setOpen(next)
        },
        choose(movesFocus: boolean) {
            actionMovedFocus.current = movesFocus
            // A picker the action opens notes the focused element, so the menu closes and its button takes focus first.
            flushSync(() => menu.setOpen(false))
            trigger.current?.focus({ preventScroll: true })
        },
    }

    return (
        <DropdownMenu
            open={menu.isOpen}
            onOpenChange={handle.openChange}
            onOpenChangeComplete={menu.onOpenChangeComplete}
        >
            <DropdownMenuTrigger
                render={
                    <Button
                        ref={trigger}
                        variant="ghost"
                        size="icon-sm"
                        aria-label={label}
                        title={title}
                        onFocus={onFocus}
                        onBlur={onBlur}
                        className={cn(
                            "size-control text-fg-tertiary hover:bg-band hover:text-fg-primary aria-expanded:bg-band aria-expanded:text-fg-primary",
                            className,
                        )}
                    />
                }
            >
                {children}
            </DropdownMenuTrigger>
            {menu.isRendered && (
                <DropdownMenuContent
                    align="end"
                    finalFocus={() => !actionMovedFocus.current && isFocusInMenu()}
                    landmarkLabel={title}
                    className="w-auto min-w-56 max-w-80"
                >
                    <RowMenuItems actions={getActions()} isClosing={!menu.isOpen} onChoose={handle.choose} />
                </DropdownMenuContent>
            )}
        </DropdownMenu>
    )
})
