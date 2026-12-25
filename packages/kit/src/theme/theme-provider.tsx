import { createContext, type ReactNode, use, useEffect, useLayoutEffect, useMemo, useState } from "react"
import { generateTheme, PRESETS, type ThemeMode } from "./generate"

export type ThemeChoice = ThemeMode | "system"

type ThemeContextValue = {
    theme: ThemeChoice
    resolvedTheme: ThemeMode
    setTheme: (theme: ThemeChoice) => void
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined)

const COLOR_SCHEME_QUERY = "(prefers-color-scheme: dark)"
export const THEME_STORAGE_KEY = "denrei-theme"
const NO_TRANSITIONS_CSS = "*, *::before, *::after { transition: none !important }"
const CHOICES: readonly ThemeChoice[] = ["light", "dark", "system"]

function systemMode(): ThemeMode {
    return window.matchMedia(COLOR_SCHEME_QUERY).matches ? "dark" : "light"
}

function readChoice(fallback: ThemeChoice): ThemeChoice {
    try {
        const stored = localStorage.getItem(THEME_STORAGE_KEY)
        return CHOICES.find((choice) => choice === stored) ?? fallback
    } catch {
        return fallback
    }
}

type ThemeProviderProps = {
    children: ReactNode
    defaultTheme?: ThemeChoice
}

export function ThemeProvider({ children, defaultTheme = "system" }: ThemeProviderProps) {
    const [theme, setThemeState] = useState<ThemeChoice>(() => readChoice(defaultTheme))
    const [system, setSystem] = useState<ThemeMode>(systemMode)

    useEffect(() => {
        const query = window.matchMedia(COLOR_SCHEME_QUERY)
        const onChange = () => setSystem(query.matches ? "dark" : "light")
        query.addEventListener("change", onChange)
        return () => query.removeEventListener("change", onChange)
    }, [])

    const resolvedTheme = theme === "system" ? system : theme
    const vars = useMemo(() => generateTheme(PRESETS[resolvedTheme]).vars, [resolvedTheme])

    // A layout effect, so tokens land before first paint; transitions are off meanwhile, or every colored element animates.
    useLayoutEffect(() => {
        const root = document.documentElement
        const noTransitions = document.createElement("style")
        noTransitions.textContent = NO_TRANSITIONS_CSS
        document.head.append(noTransitions)

        for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value)
        root.classList.toggle("dark", resolvedTheme === "dark")
        root.style.colorScheme = resolvedTheme

        // Reading a style forces the restyle to run before the rule is removed.
        const panel = getComputedStyle(root).getPropertyValue("--panel")
        document.querySelector('meta[name="theme-color"]')?.setAttribute("content", panel)
        noTransitions.remove()
    }, [vars, resolvedTheme])

    const value = useMemo<ThemeContextValue>(
        () => ({
            theme,
            resolvedTheme,
            setTheme: (next) => {
                try {
                    localStorage.setItem(THEME_STORAGE_KEY, next)
                } catch {}
                setThemeState(next)
            },
        }),
        [theme, resolvedTheme],
    )
    return <ThemeContext value={value}>{children}</ThemeContext>
}

export function useTheme(): ThemeContextValue {
    const context = use(ThemeContext)
    if (!context) throw new Error("useTheme must be used within a ThemeProvider")
    return context
}
