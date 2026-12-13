import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { memo, type ReactNode } from "react"
import { cn } from "../../lib/utils"

export type PropGroupProps = { title: ReactNode; action?: ReactNode; children: ReactNode }

export const PropGroup = memo(function PropGroup({ title, action, children }: PropGroupProps) {
    return (
        <section className="mb-6">
            <div className="mb-1 flex items-center justify-between gap-2">
                <h2 className="px-2 font-medium text-fg-tertiary text-ui">{title}</h2>
                {action}
            </div>
            <div className="flex flex-col">{children}</div>
        </section>
    )
})

export type PropRowProps = useRender.ComponentProps<"button"> & {
    icon: ReactNode
}

export const PropRow = memo(function PropRow({ icon, className, children, render, ...props }: PropRowProps) {
    return useRender({
        defaultTagName: "button",
        render,
        props: mergeProps<"button">(
            {
                type: render ? undefined : "button",
                className: cn(
                    "flex h-prop w-full min-w-0 items-center gap-2.5 rounded-lg px-2 text-left font-medium text-fg-secondary text-ui transition-colors duration-150 hover:bg-band hover:text-fg-primary hover:duration-0 aria-expanded:bg-band aria-expanded:text-fg-primary",
                    className,
                ),
                children: (
                    <>
                        <span className="grid size-4 shrink-0 place-items-center [&_svg]:size-3.5">{icon}</span>
                        <span className="min-w-0 flex-1 truncate">{children}</span>
                    </>
                ),
            },
            props,
        ),
    })
})
