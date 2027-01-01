import { Button, buttonVariants } from "@denrei/kit/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@denrei/kit/components/ui/tooltip"
import { cn } from "@denrei/kit/lib/utils"
import type { ComponentProps, ReactNode } from "react"

export type ToolbarFrameProps = { isOverlay?: boolean; children: ReactNode }

export function ToolButton({ label, children, ...props }: ComponentProps<typeof Button> & { label: string }) {
    return (
        <Tooltip>
            <TooltipTrigger
                render={
                    <Button variant="ghost" size="icon-sm" aria-label={label} {...props}>
                        {children}
                    </Button>
                }
            />
            <TooltipContent>{label}</TooltipContent>
        </Tooltip>
    )
}

export function ToolLink({ label, children, ...props }: ComponentProps<"a"> & { label: string }) {
    return (
        <Tooltip>
            <TooltipTrigger
                render={
                    <a className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }))} {...props}>
                        {children}
                        <span className="sr-only">{label}</span>
                    </a>
                }
            />
            <TooltipContent>{label}</TooltipContent>
        </Tooltip>
    )
}

export function ToolbarFrame({ isOverlay = true, children }: ToolbarFrameProps) {
    return (
        <div
            data-slot="media-toolbar"
            contentEditable={false}
            className={cn(
                "flex shrink-0 items-center gap-controls-1",
                isOverlay && "absolute top-2 right-2 rounded-lg bg-popover/90",
            )}
        >
            {children}
        </div>
    )
}
