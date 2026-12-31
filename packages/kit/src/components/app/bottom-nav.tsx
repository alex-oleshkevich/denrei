import { useRender } from "@base-ui/react/use-render"
import type { ReactElement, ReactNode } from "react"

export type BottomNavItem = {
    id: string
    label: string
    icon: ReactNode
    render: ReactElement
    isCurrent?: boolean
}

export type BottomNavProps = { items: readonly BottomNavItem[]; action?: ReactNode }

export function BottomNav({ items, action }: BottomNavProps) {
    return (
        <div data-slot="bottom-nav" className="sticky bottom-0 z-20 shrink-0">
            {action && <div className="absolute right-4 bottom-full mb-4">{action}</div>}
            <nav
                aria-label="Main"
                className="flex border-line-secondary border-t bg-panel pb-[env(safe-area-inset-bottom)]"
            >
                {items.map((item) => (
                    <BottomNavTab key={item.id} item={item} />
                ))}
            </nav>
        </div>
    )
}

type BottomNavTabProps = { item: BottomNavItem }

function BottomNavTab({ item }: BottomNavTabProps) {
    return useRender({
        render: item.render,
        props: {
            "aria-current": item.isCurrent ? "page" : undefined,
            className:
                "press-shrink group flex h-header min-w-0 flex-1 flex-col items-center justify-center gap-0.5 font-medium text-fg-tertiary text-meta outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset disabled:opacity-50 aria-[current=page]:text-fg-primary",
            children: (
                <>
                    <span
                        aria-hidden
                        className="flex h-6 w-12 items-center justify-center rounded-full group-aria-[current=page]:bg-selected [&_svg]:size-4.5"
                    >
                        {item.icon}
                    </span>
                    <span className="max-w-full truncate">{item.label}</span>
                </>
            ),
        },
    })
}
