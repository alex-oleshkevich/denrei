import { memo } from "react"
import { cn } from "../../lib/utils"

export const HUES = ["red", "orange", "amber", "green", "teal", "blue", "indigo", "purple", "pink"] as const
export type Hue = (typeof HUES)[number]

const FNV_OFFSET_BASIS = 0x811c9dc5
const FNV_PRIME = 0x01000193

export function hueFor(id: string): Hue {
    let hash = FNV_OFFSET_BASIS
    for (let index = 0; index < id.length; index++) hash = Math.imul(hash ^ id.charCodeAt(index), FNV_PRIME)
    return HUES[(hash >>> 0) % HUES.length] as Hue
}

export const hueSolidClass: Record<Hue, string> = {
    red: "bg-hue-red-solid",
    orange: "bg-hue-orange-solid",
    amber: "bg-hue-amber-solid",
    green: "bg-hue-green-solid",
    teal: "bg-hue-teal-solid",
    blue: "bg-hue-blue-solid",
    indigo: "bg-hue-indigo-solid",
    purple: "bg-hue-purple-solid",
    pink: "bg-hue-pink-solid",
}

export type InitialMarkProps = {
    name: string
    hue: Hue
    className?: string
}

export const InitialMark = memo(function InitialMark({ name, hue, className }: InitialMarkProps) {
    return (
        <span
            aria-hidden
            className={cn(
                "grid size-4 shrink-0 place-items-center rounded-sm font-bold text-glyph-xs text-on-solid",
                hueSolidClass[hue],
                className,
            )}
        >
            {name.charAt(0).toUpperCase()}
        </span>
    )
})
