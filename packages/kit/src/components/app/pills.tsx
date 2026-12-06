import { type ComponentProps, memo, type ReactNode } from "react"
import { cn } from "../../lib/utils"

export type PillTone = "neutral" | "brand" | "danger"

/** Text colour and dot fill per tone (static strings so Tailwind sees every class). */
const toneText: Record<PillTone, string> = {
    neutral: "text-fg-secondary",
    brand: "text-primary",
    danger: "text-error",
}
const toneDot: Record<PillTone, string> = {
    neutral: "bg-fg-tertiary",
    brand: "bg-brand",
    danger: "bg-error",
}

export type PillProps = Omit<ComponentProps<"span">, "children"> & {
    children: ReactNode
    /** Colours the text and the `dot`. Default `neutral`. */
    tone?: PillTone
    /** Leading tone-coloured dot. Ignored when `icon` is set. */
    dot?: boolean
    /** Leading 12px icon (or any custom glyph); wins over `dot`. */
    icon?: ReactNode
}

/** 22px metadata chip: hairline border, optional tone, dot or icon. Meaning always rides on the text, never colour alone. */
export const Pill = memo(function Pill({ children, tone = "neutral", dot, icon, className, ...props }: PillProps) {
    return (
        <span
            className={cn(
                "flex h-pill shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-line-secondary px-2 text-meta [&_svg]:size-3",
                toneText[tone],
                className,
            )}
            {...props}
        >
            {icon ?? (dot && <span aria-hidden className={cn("size-2 shrink-0 rounded-full", toneDot[tone])} />)}
            {children}
        </span>
    )
})

export type ChipProps = Omit<ComponentProps<"button">, "children"> & {
    icon?: ReactNode
    label: ReactNode
}

/** 30px property chip rendered as a `<button>` that spreads props and ref, so it can be a picker or menu trigger. */
export const Chip = memo(function Chip({ icon, label, className, ...props }: ChipProps) {
    return (
        <button
            type="button"
            className={cn(
                "flex h-control max-w-[220px] items-center gap-1.5 rounded-lg border border-line-secondary bg-panel px-2 text-fg-secondary text-ui hover:bg-band hover:text-fg-primary aria-expanded:bg-band [&_svg]:size-3.5 [&_svg]:shrink-0",
                className,
            )}
            {...props}
        >
            {icon && <span className="grid size-4 shrink-0 place-items-center">{icon}</span>}
            <span className="min-w-0 truncate">{label}</span>
        </button>
    )
})
