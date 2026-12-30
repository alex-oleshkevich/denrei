import type { ComponentProps, CSSProperties } from "react"
import { cn } from "../lib/utils"
import { generateTheme, PRESETS, type ThemeMode } from "./generate"

const styles = new Map<ThemeMode, CSSProperties>()

function themeStyle(mode: ThemeMode): CSSProperties {
    let style = styles.get(mode)
    if (!style) {
        style = { ...generateTheme(PRESETS[mode]).vars, colorScheme: mode } as CSSProperties
        styles.set(mode, style)
    }
    return style
}

export type ThemeScopeProps = ComponentProps<"div"> & { mode: ThemeMode }

/** Draws its children in one theme, whatever the theme of the app is. */
export function ThemeScope({ mode, className, style, ...props }: ThemeScopeProps) {
    return (
        <div
            className={cn(mode, "bg-panel text-fg-primary text-ui", className)}
            style={{ ...themeStyle(mode), ...style }}
            {...props}
        />
    )
}
