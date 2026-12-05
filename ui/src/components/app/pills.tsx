import { type ComponentProps, memo, type ReactNode } from "react"
import { cn } from "@/lib/utils"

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
