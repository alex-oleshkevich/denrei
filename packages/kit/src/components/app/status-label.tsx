import type { ComponentType } from "react"
import { cn } from "../../lib/utils"

export type StatusLabelProps = {
    icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>
    label: string
    /** The icon's semantic color, such as `text-error`. */
    iconClassName: string
}

export function StatusLabel({ icon: Icon, label, iconClassName }: StatusLabelProps) {
    return (
        <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-fg-secondary text-ui">
            <Icon aria-hidden className={cn("size-3.5 shrink-0", iconClassName)} />
            <span>{label}</span>
        </span>
    )
}
