import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuSeparator,
    ContextMenuSub,
    ContextMenuSubContent,
    ContextMenuSubTrigger,
    ContextMenuTrigger,
} from "@denrei/kit/components/ui/context-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "@denrei/kit/components/ui/tooltip"
import { Check } from "lucide-react"
import { type ComponentType, memo, type ReactElement, type ReactNode, useState } from "react"

/** One entry of a context menu. `checked` shows a check (the current choice). */
export type ContextMenuAction =
    | {
          type?: "item"
          id: string
          label: string
          icon?: ReactNode
          checked?: boolean
          destructive?: boolean
          /** Disabled item. `disabledReason` is the tooltip; the item does not run. */
          disabled?: boolean
          disabledReason?: string
          onSelect: () => void
      }
    | { type: "submenu"; id: string; label: string; icon?: ReactNode; items: readonly ContextMenuAction[] }
    | { type: "separator"; id: string }
    | { type: "link"; id: string; label: string; render: ReactElement }

type ActionListProps = { actions: readonly ContextMenuAction[] }

function ActionList({ actions }: ActionListProps) {
    return actions.map((a) => {
        if (a.type === "separator") return <ContextMenuSeparator key={a.id} />
        if (a.type === "submenu") {
            return (
                <ContextMenuSub key={a.id}>
                    <ContextMenuSubTrigger>
                        <span className="grid size-4 place-items-center">{a.icon}</span>
                        {a.label}
                    </ContextMenuSubTrigger>
                    <ContextMenuSubContent className="max-h-80">
                        <ActionList actions={a.items} />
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
        const item = (
            <ContextMenuItem
                key={a.disabled ? undefined : a.id}
                variant={a.destructive ? "destructive" : "default"}
                disabled={a.disabled}
                className={a.disabled ? "w-full cursor-not-allowed bg-band text-fg-tertiary" : undefined}
                onClick={a.disabled ? undefined : a.onSelect}
            >
                <span className="grid size-4 place-items-center">{a.icon}</span>
                <span className="min-w-0 truncate">{a.label}</span>
                {a.checked && <Check className="ml-auto !text-fg-primary" />}
            </ContextMenuItem>
        )
        if (!a.disabled) return item
        return (
            <Tooltip key={a.id}>
                <TooltipTrigger render={<span className="block" />}>{item}</TooltipTrigger>
                <TooltipContent>{a.disabledReason}</TooltipContent>
            </Tooltip>
        )
    })
}

type LazyActionsProps<P> = { props: P; getActions: (props: P) => readonly ContextMenuAction[] }

/**
 * Builds actions only while open, so rows pay nothing for their menu until right-clicked. `getActions` runs during
 * render here, so it may be a hook (subscribe to the store, read router state); the menu then updates live.
 */
function LazyActions<P>({ props, getActions }: LazyActionsProps<P>) {
    const useActions = getActions
    return <ActionList actions={useActions(props)} />
}

/**
 * Adds a right-click menu to `Component`. Its root must spread DOM props and `ref`: the trigger renders the
 * component itself, so there is no extra wrapper element.
 */
export function withContextMenu<P extends object>(
    Component: ComponentType<P>,
    getActions: (props: P) => readonly ContextMenuAction[],
) {
    function WithContextMenu(props: P) {
        const [open, setOpen] = useState(false)

        return (
            <ContextMenu onOpenChange={setOpen}>
                <ContextMenuTrigger render={<Component {...props} />} />
                {open && (
                    <ContextMenuContent>
                        <LazyActions props={props} getActions={getActions} />
                    </ContextMenuContent>
                )}
            </ContextMenu>
        )
    }
    WithContextMenu.displayName = `withContextMenu(${Component.displayName ?? Component.name})`

    return memo(WithContextMenu)
}
