import { useRender } from "@base-ui/react/use-render"
import type { ReactElement, ReactNode } from "react"
import { cn } from "../../lib/utils"

export type NavTabsItem = {
    id: string
    label: string
    icon: ReactNode
    render: ReactElement
    isCurrent?: boolean
}

export type NavTabsProps = { "aria-label": string; items: readonly NavTabsItem[]; end?: ReactNode }

export function NavTabs({ "aria-label": label, items, end }: NavTabsProps) {
    return (
        // An inset shadow, not a border: the underline of the current tab covers it without overflowing the scroller.
        <nav
            aria-label={label}
            className="flex h-10 shrink-0 items-stretch gap-0.5 overflow-x-auto px-2 inset-shadow-[0_-1px_var(--color-line-secondary)]"
        >
            {items.map((item) => (
                <NavTab key={item.id} item={item} />
            ))}
            {end && <div className="ml-auto flex shrink-0 items-center">{end}</div>}
        </nav>
    )
}

type NavTabProps = { item: NavTabsItem }

function NavTab({ item }: NavTabProps) {
    return useRender({
        render: item.render,
        props: {
            "aria-current": item.isCurrent ? "page" : undefined,
            className: cn(
                "relative flex h-full shrink-0 items-center gap-1.5 rounded-md px-2 font-medium text-fg-tertiary text-ui outline-none hover:text-fg-primary focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset [&_svg]:size-3.5",
                item.isCurrent &&
                    "text-fg-primary after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-brand [&_svg]:text-primary",
            ),
            children: (
                <>
                    <span aria-hidden className="flex">
                        {item.icon}
                    </span>
                    {item.label}
                </>
            ),
        },
    })
}
