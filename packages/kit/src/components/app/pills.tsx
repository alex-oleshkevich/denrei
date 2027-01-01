import { type ComponentProps, memo, type ReactNode } from "react"
import { cn } from "../../lib/utils"
import { type AgentChange, CORNER_BADGE, useAgentMotion, useLeaving, ValueSwap } from "./agent-change"
import { type Hue, hueSolidClass } from "./initial-mark"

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
                "inline-flex h-pill shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-line-secondary px-[7px] text-meta [&_svg]:size-3",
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
    iconClassName?: string
    label: ReactNode
    /** What an agent just changed. The chip shows it when `changeValue` is what changed. */
    change?: AgentChange
    changeValue?: string | number | null
}

/** 30px property chip rendered as a `<button>` that spreads props and ref, so it can be a picker or menu trigger. */
export const Chip = memo(function Chip({
    icon,
    iconClassName,
    label,
    change,
    changeValue,
    className,
    ...props
}: ChipProps) {
    const motion = useAgentMotion(changeValue, change, CORNER_BADGE)
    return (
        <button
            type="button"
            className={cn(
                "press-shrink relative flex h-control max-w-[220px] items-center gap-1.5 rounded-lg border border-line-secondary bg-panel px-2 text-fg-secondary text-ui hover:bg-band hover:text-fg-primary aria-expanded:bg-band disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0",
                motion.className,
                className,
            )}
            {...props}
        >
            {icon && (
                <span aria-hidden className={cn("grid size-4 shrink-0 place-items-center", iconClassName)}>
                    <ValueSwap value={changeValue} change={change}>
                        {icon}
                    </ValueSwap>
                </span>
            )}
            <span className="min-w-0 truncate">
                <ValueSwap value={changeValue} change={change} truncates>
                    {label}
                </ValueSwap>
            </span>
            {motion.badge}
        </button>
    )
})

export type HueDotProps = { hue: Hue; className?: string }

export function HueDot({ hue, className }: HueDotProps) {
    return <span aria-hidden className={cn("size-2 shrink-0 rounded-full", hueSolidClass[hue], className)} />
}

export type LabelPillProps = { name: string; hue: Hue; className?: string }

export const LabelPill = memo(function LabelPill({ name, hue, className }: LabelPillProps) {
    return (
        <Pill
            title={name}
            className={cn("min-w-0 max-w-48", className)}
            icon={<HueDot hue={hue} className="size-1.5 opacity-80" />}
        >
            <span className="truncate">{name}</span>
        </Pill>
    )
})

export type LabelData = { label_id: string; name: string; hue: Hue }

export type LabelPillsProps = {
    labels: readonly LabelData[]
    className?: string
    /** Show only the first `max` pills; the rest are named for screen readers only. */
    max?: number
    /** What an agent just changed. A label it added scales in, a label it took away fades out. */
    change?: AgentChange
}

const labelKey = (label: LabelData) => label.label_id

export const LabelPills = memo(function LabelPills({ labels, className, max, change }: LabelPillsProps) {
    const { items, leavingKeys, addedKeys } = useLeaving(labels, labelKey, change)
    // A leaving pill keeps its place among the first `max`, so the row never grows for the fade.
    const shown = items.slice(0, max)
    const hidden = labels.filter((label) => !shown.includes(label))
    if (!items.length) return null
    return (
        <span className={cn("flex min-w-0 flex-wrap gap-1", className)}>
            {shown.map(({ label_id, name, hue }) => (
                <LabelPill
                    key={label_id}
                    name={name}
                    hue={hue}
                    className={cn(leavingKeys.has(label_id) && "change-out", addedKeys.has(label_id) && "change-pop")}
                />
            ))}
            {hidden.length > 0 && <span className="sr-only">{hidden.map((label) => label.name).join(", ")}</span>}
        </span>
    )
})

export type PillListItem = { key: string; text: string; title: string }

export type PillListProps = { items: readonly PillListItem[]; className?: string }

export const PillList = memo(function PillList({ items, className }: PillListProps) {
    return (
        <span className={cn("flex flex-wrap gap-1.5", className)}>
            {items.map((item) => (
                <Pill key={item.key} title={item.title} className="min-w-0 max-w-full">
                    <span className="truncate">{item.text}</span>
                </Pill>
            ))}
        </span>
    )
})
