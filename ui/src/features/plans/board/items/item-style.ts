import type { Hue } from "@denrei/kit/components/app/initial-mark"
import type { CSSProperties } from "react"

/** Sets the color that the classes below mix with the panel. */
export const hueStyle = (hue: Hue | undefined) => ({ "--item-hue": hue && `var(--hue-${hue}-solid)` }) as CSSProperties

export const tintedBackground = "bg-[color-mix(in_oklab,var(--item-hue)_22%,var(--panel))]"
export const tintedFill = "fill-[color-mix(in_oklab,var(--item-hue)_22%,var(--panel))]"
