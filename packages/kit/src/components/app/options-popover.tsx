import type { ReactNode } from "react"
import { Button } from "../ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"

export type OptionsPopoverProps = { label: string; icon: ReactNode; children: ReactNode }

export function OptionsPopover({ label, icon, children }: OptionsPopoverProps) {
    return (
        <Popover>
            <PopoverTrigger
                render={
                    <Button variant="ghost" size="icon" aria-label={label}>
                        {icon}
                    </Button>
                }
            />
            <PopoverContent align="end" aria-label={label} className="w-[300px] gap-3 p-3">
                {children}
            </PopoverContent>
        </Popover>
    )
}

export type OptionRowProps = { label: string; children: ReactNode }

export function OptionRow({ label, children }: OptionRowProps) {
    return (
        <div className="flex h-prop items-center gap-2.5 text-fg-secondary text-ui max-md:h-touch">
            {label}
            <span className="ml-auto flex items-center">{children}</span>
        </div>
    )
}
