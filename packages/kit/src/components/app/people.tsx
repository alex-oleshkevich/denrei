// Person: the one avatar for members and agents, with an optional reason badge.
import { type CSSProperties, memo, type ReactNode } from "react"
import { cn } from "../../lib/utils"

/** Anything shaped like a person or agent; `initials` default to the first letters of the name. */
/** The hues `index.css` defines a `--hue-*-solid` colour for. */
export type AvatarHue = "indigo" | "green" | "orange"
export type PersonData = { name: string; hue: AvatarHue; initials?: string; agent?: boolean; icon?: ReactNode }
export type AvatarSize = 16 | 18 | 20 | 24 | 28 | 32 | 40

const MAX_SINGLE_INITIAL_SIZE = 18

const dimClass: Record<AvatarSize, string> = {
    16: "size-4",
    18: "size-[18px]",
    20: "size-5",
    24: "size-6",
    28: "size-7",
    32: "size-8",
    40: "size-10",
}
/** Initials font per size (≤20px glyph-xs, 24–32px meta, 40 body). */
const faceClass: Record<AvatarSize, string> = {
    16: "text-glyph-xs",
    18: "text-glyph-xs",
    20: "text-glyph-xs",
    24: "text-meta",
    28: "text-meta",
    32: "text-meta",
    40: "text-body",
}
/** Agent-square radius per size. */
const agentRadius: Record<AvatarSize, string> = {
    16: "rounded-sm",
    18: "rounded-sm",
    20: "rounded-sm",
    24: "rounded-md",
    28: "rounded-[7px]",
    32: "rounded-[8px]",
    40: "rounded-[10px]",
}
/** Brand-dot size and ring per avatar size. */
const dotClass: Record<AvatarSize, string> = {
    16: "size-2 border-[1.5px]",
    18: "size-2 border-[1.5px]",
    20: "size-2 border-[1.5px]",
    24: "size-2.5 border-[1.5px]",
    28: "size-2.5 border-2",
    32: "size-2.5 border-2",
    40: "size-3.5 border-2",
}

/** One style object per hue, created once, so avatars never allocate per render. */
const avatarStyles = new Map<AvatarHue, CSSProperties>()
function avatarStyle(hue: AvatarHue): CSSProperties {
    let style = avatarStyles.get(hue)
    if (!style) {
        style = { background: `var(--hue-${hue}-solid)` }
        avatarStyles.set(hue, style)
    }
    return style
}

function initialsFromName(name: string): string {
    const parts = name.trim().split(/\s+/)
    return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase()
}

function initialsOf(person: PersonData, size: AvatarSize): string {
    // Two glyphs are unreadable at small sizes: they show a single initial.
    const full = person.initials ?? initialsFromName(person.name)
    return size <= MAX_SINGLE_INITIAL_SIZE ? full.slice(0, 1) : full
}

export type PersonProps = {
    /** Undefined renders the dashed "Unassigned" placeholder. */
    person?: PersonData
    size?: AvatarSize
    /** Badge slot: content (a 10px glyph) shown in a 14px panel-ringed circle at the bottom-right corner. */
    badge?: ReactNode
    className?: string
}

/** Avatar: solid hue circle (humans) or rounded square with a brand dot (agents); optional badge. */
export const Person = memo(function Person({ person, size = 18, badge, className }: PersonProps) {
    if (!person) {
        return (
            <span
                role="img"
                aria-label="Unassigned"
                title="Unassigned"
                className={cn(
                    "inline-block shrink-0 rounded-full border border-fg-tertiary border-dashed",
                    dimClass[size],
                    className,
                )}
            />
        )
    }
    const label = person.agent ? `${person.name} · agent` : person.name

    return (
        <span role="img" aria-label={label} title={label} className={cn("relative inline-flex shrink-0", className)}>
            <span
                aria-hidden
                className={cn(
                    dimClass[size],
                    faceClass[size],
                    "grid shrink-0 place-items-center font-semibold text-on-solid leading-none",
                    person.agent ? agentRadius[size] : "rounded-full",
                )}
                style={avatarStyle(person.hue)}
            >
                {person.icon ?? initialsOf(person, size)}
            </span>
            {person.agent && (
                <span
                    aria-hidden
                    className={cn("absolute -right-0.5 -bottom-0.5 rounded-full border-panel bg-brand", dotClass[size])}
                />
            )}
            {badge && (
                // Pushed past the corner so it clears two-letter initials ("DE", "CX").
                <span
                    aria-hidden
                    className="absolute -right-1.5 -bottom-1.5 grid size-3.5 place-items-center rounded-full bg-panel ring-2 ring-panel"
                >
                    {badge}
                </span>
            )}
        </span>
    )
})
