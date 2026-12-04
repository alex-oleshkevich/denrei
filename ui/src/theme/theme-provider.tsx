import { createContext, type ReactNode, use, useEffect, useLayoutEffect, useMemo, useState } from "react"
import { generateTheme, PRESETS, type ThemeMode } from "./generate"

export type ThemeChoice = ThemeMode | "system"

type ThemeContextValue = {
    /** The user's choice, which may be "system". */
    theme: ThemeChoice
    /** The mode on screen: the choice, or the system's when the choice is "system". */
    resolvedTheme: ThemeMode
    setTheme: (theme: ThemeChoice) => void
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined)

const COLOR_SCHEME_QUERY = "(prefers-color-scheme: dark)"
const CHOICES: readonly ThemeChoice[] = ["light", "dark", "system"]

function systemMode(): ThemeMode {
    return window.matchMedia(COLOR_SCHEME_QUERY).matches ? "dark" : "light"
}

function readChoice(storageKey: string, fallback: ThemeChoice): ThemeChoice {
    try {
        const stored = localStorage.getItem(storageKey)
        return CHOICES.find((choice) => choice === stored) ?? fallback
    } catch {
        // Storage is unavailable (private mode, blocked cookies): use the default.
        return fallback
    }
}

export type ThemeProviderProps = {
    children: ReactNode
    defaultTheme?: ThemeChoice
    storageKey?: string
}

/** Generates the theme tokens for the chosen mode and writes them onto <html>, with the `light`/`dark` class. */
export function ThemeProvider({ children, defaultTheme = "system", storageKey = "denrei-theme" }: ThemeProviderProps) {
    const [theme, setThemeState] = useState<ThemeChoice>(() => readChoice(storageKey, defaultTheme))
    const [system, setSystem] = useState<ThemeMode>(systemMode)

    useEffect(() => {
        const query = window.matchMedia(COLOR_SCHEME_QUERY)
        const onChange = () => setSystem(query.matches ? "dark" : "light")
        query.addEventListener("change", onChange)
        return () => query.removeEventListener("change", onChange)
    }, [])

    const resolvedTheme = theme === "system" ? system : theme
    const vars = useMemo(() => generateTheme(PRESETS[resolvedTheme]).vars, [resolvedTheme])

    // A layout effect, so the tokens land before the first paint.
    useLayoutEffect(() => {
        const root = document.documentElement
        for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value)
        root.classList.toggle("dark", resolvedTheme === "dark")
        root.classList.toggle("light", resolvedTheme === "light")
        root.style.colorScheme = resolvedTheme
    }, [vars, resolvedTheme])

    const value = useMemo<ThemeContextValue>(
        () => ({
            theme,
            resolvedTheme,
            setTheme: (next) => {
                try {
                    localStorage.setItem(storageKey, next)
                } catch {
                    // Storage is unavailable: the choice lasts for this page load only.
                }
                setThemeState(next)
            },
        }),
        [theme, resolvedTheme, storageKey],
    )
    return <ThemeContext value={value}>{children}</ThemeContext>
}

export function useTheme(): ThemeContextValue {
    const context = use(ThemeContext)
    if (!context) throw new Error("useTheme must be used within a ThemeProvider")
    return context
}
