import type { RowMenuAction } from "@denrei/kit/components/app/row-menu"
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuSeparator,
    ContextMenuShortcut,
    ContextMenuSub,
    ContextMenuSubContent,
    ContextMenuSubTrigger,
    ContextMenuTrigger,
} from "@denrei/kit/components/ui/context-menu"
import { isFocusInMenu, useSheetMenu } from "@denrei/kit/components/ui/mobile-sheet"
import { Check } from "lucide-react"
import { type ComponentType, memo, useRef } from "react"

export type ContextMenuAction = RowMenuAction

type ActionListProps = {
    actions: readonly ContextMenuAction[]
    isClosing: boolean
    onChoose: (movesFocus: boolean) => void
}

function ActionList({ actions, isClosing, onChoose }: ActionListProps) {
    return actions.map((a) => {
        if (a.type === "separator") return <ContextMenuSeparator key={a.id} />
        if (a.type === "submenu") {
            return (
                <ContextMenuSub key={a.id}>
                    <ContextMenuSubTrigger>
                        {a.icon && <span className="grid size-4 place-items-center">{a.icon}</span>}
                        {a.label}
                    </ContextMenuSubTrigger>
                    <ContextMenuSubContent className="max-h-80">
                        <ActionList actions={a.items} isClosing={isClosing} onChoose={onChoose} />
                    </ContextMenuSubContent>
                </ContextMenuSub>
            )
        }
        if (a.type === "link") {
            return (
                <ContextMenuItem key={a.id} render={a.render}>
                    <span className="min-w-0 truncate">{a.label}</span>
                </ContextMenuItem>
            )
        }
        return (
            <ContextMenuItem
                key={a.id}
                variant={a.destructive ? "destructive" : "default"}
                disabled={a.disabled}
                onClick={() => {
                    if (isClosing) return
                    onChoose(Boolean(a.movesFocus))
                    a.onSelect()
                }}
            >
                {a.icon && <span className="grid size-4 place-items-center">{a.icon}</span>}
                <span className="min-w-0 truncate">{a.label}</span>
                {a.shortcut && <ContextMenuShortcut>{a.shortcut}</ContextMenuShortcut>}
                {a.checked && <Check className="ml-auto !text-fg-primary" />}
            </ContextMenuItem>
        )
    })
}

type LazyActionsProps<P> = {
    props: P
    getActions: (props: P) => readonly ContextMenuAction[]
    isClosing: boolean
    onChoose: (movesFocus: boolean) => void
}

/**
 * Builds actions only while open, so rows pay nothing for their menu until right-clicked. `getActions` runs during
 * render here, so it may be a hook (subscribe to the store, read router state); the menu then updates live.
 */
function LazyActions<P>({ props, getActions, isClosing, onChoose }: LazyActionsProps<P>) {
    const useActions = getActions
    return <ActionList actions={useActions(props)} isClosing={isClosing} onChoose={onChoose} />
}

/**
 * Adds a right-click menu to `Component`. Its root must spread DOM props and `ref`: the trigger renders the
 * component itself, so there is no extra wrapper element.
 */
export function withContextMenu<P extends object>(
    Component: ComponentType<P>,
    getActions: (props: P) => readonly ContextMenuAction[],
    getPhoneTitle?: (props: P) => string | undefined,
) {
    function WithContextMenu(props: P) {
        const menu = useSheetMenu()
        const actionMovedFocus = useRef(false)
        const suppressTap = useRef(false)
        const phoneTitle = getPhoneTitle?.(props)

        return (
            <ContextMenu
                onOpenChange={(next) => {
                    if (next) {
                        actionMovedFocus.current = false
                        suppressTap.current = Boolean(phoneTitle)
                    }
                    menu.setOpen(next)
                }}
                onOpenChangeComplete={menu.onOpenChangeComplete}
            >
                <ContextMenuTrigger
                    render={<Component {...props} />}
                    onPointerDownCapture={
                        phoneTitle
                            ? () => {
                                  suppressTap.current = false
                              }
                            : undefined
                    }
                    onClickCapture={
                        phoneTitle
                            ? (event) => {
                                  // Releasing a long press can synthesize a click on the issue link.
                                  if (!suppressTap.current || !event.detail) return
                                  suppressTap.current = false
                                  event.preventDefault()
                                  event.stopPropagation()
                              }
                            : undefined
                    }
                />
                {menu.isRendered && (
                    <ContextMenuContent
                        sheetTitle={phoneTitle}
                        finalFocus={() => !actionMovedFocus.current && isFocusInMenu()}
                    >
                        <LazyActions
                            props={props}
                            getActions={getActions}
                            isClosing={!menu.isOpen}
                            onChoose={(movesFocus) => {
                                actionMovedFocus.current = movesFocus
                            }}
                        />
                    </ContextMenuContent>
                )}
            </ContextMenu>
        )
    }
    WithContextMenu.displayName = `withContextMenu(${Component.displayName ?? Component.name})`

    return memo(WithContextMenu)
}
