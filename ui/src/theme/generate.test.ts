import { formatCss, interpolate, oklch, parse, wcagContrast } from "culori"
import { describe, expect, test } from "vitest"
import css from "../index.css?raw"
import { generateTheme, HUE_ANGLE, PRESETS, type ThemeMode } from "./generate"

const modes: ThemeMode[] = ["light", "dark"]

/**
 * Linear colours the presets are calibrated against. Dark: computed styles measured in the Linear app (frame, panel,
 * card, band, sidebar active; primary/body/secondary/placeholder text; panel border). Light: Linear's light palette.
 */
const REFERENCE = {
    dark: {
        "level-0": "lch(2.6% 0.4 272)",
        "level-1": "lch(5.52% 0.4 272)",
        "level-2": "lch(9.23% 0.85 272)",
        "level-3": "lch(10.15% 0.59 272)",
        selected: "lch(13.85% 1.3 272)",
        "fg-primary": "lch(100% 0 272)",
        "fg-secondary": "lch(90.45% 1.2 272)",
        "fg-tertiary": "lch(61.95% 1.3 272)",
        "fg-quaternary": "lch(39.45% 1.4 272)",
        "line-primary": "lch(9.84% 1.48 272)",
    },
    light: {
        "level-0": "#ffffff",
        "level-1": "#f8f8f8",
        "level-2": "#f4f4f4",
        "level-3": "#f0f0f0",
        "fg-primary": "#282a30",
        "fg-secondary": "#3c4149",
        "fg-tertiary": "#636465",
        "fg-quaternary": "#86848d",
        "line-primary": "#e9e8ea",
        "line-secondary": "#e4e2e4",
    },
} as const

/** WCAG contrast of two CSS colours. */
function contrastOf(a: string, b: string): number {
    const ca = parse(a)
    const cb = parse(b)
    if (!ca || !cb) {
        throw new Error("contrastOf: unparsable colour")
    }
    return wcagContrast(ca, cb)
}

describe("generateTheme", () => {
    for (const mode of modes) {
        const theme = generateTheme(PRESETS[mode])
        const v = (name: string) => theme.vars[name] as string
        const levels = ["--level-0", "--level-1", "--level-2", "--level-3"].map(v)

        test(`${mode}: on-accent text meets AA on the brand fill and its hover`, () => {
            expect(contrastOf(v("--brand-foreground"), v("--brand"))).toBeGreaterThanOrEqual(4.5)
            expect(contrastOf(v("--brand-foreground"), v("--brand-hover"))).toBeGreaterThanOrEqual(4.5)
        })

        test(`${mode}: every text tier meets AA on every surface it sits on`, () => {
            // index.css: the levels (panel, band, frame, tile), --popover and its 8% band, --selected.
            const popover = v("--popover")
            const surfaces = [
                ...levels,
                popover,
                formatCss(interpolate([popover, v("--fg-primary")], "oklch")(0.08)),
                v("--selected"),
            ]
            for (const tier of ["--fg-primary", "--fg-secondary", "--fg-tertiary"]) {
                for (const bg of surfaces) {
                    expect(contrastOf(v(tier), bg), `${tier} on ${bg}`).toBeGreaterThanOrEqual(4.5)
                }
            }
            // The hierarchy holds: primary > secondary > tertiary > quaternary (icons and placeholders, below AA).
            const order = ["--fg-primary", "--fg-secondary", "--fg-tertiary", "--fg-quaternary"]
            for (let i = 0; i < order.length - 1; i++) {
                expect(contrastOf(v(order[i] as string), v("--level-0")), `${order[i]} stronger`).toBeGreaterThan(
                    contrastOf(v(order[i + 1] as string), v("--level-0")),
                )
            }
        })

        test(`${mode}: on-solid text meets AA on every hue solid`, () => {
            for (const name of Object.keys(HUE_ANGLE)) {
                expect(contrastOf(v("--on-solid"), v(`--hue-${name}-solid`)), name).toBeGreaterThanOrEqual(4.6)
            }
        })

        test(`${mode}: brand and error text meet AA on every level`, () => {
            for (const level of levels) {
                expect(contrastOf(v("--brand-text"), level), level).toBeGreaterThanOrEqual(4.5)
                expect(contrastOf(v("--error"), level), level).toBeGreaterThanOrEqual(4.5)
            }
        })

        test(`${mode}: accent keeps its hue`, () => {
            const want = oklch(PRESETS[mode].accent)?.h ?? Number.NaN
            for (const name of ["--brand", "--brand-hover", "--brand-text"]) {
                const got = oklch(v(name))?.h ?? Number.NaN
                expect(Math.abs(got - want), name).toBeLessThanOrEqual(2)
            }
        })

        test(`${mode}: preset lands within 2 L of the reference table`, () => {
            for (const [token, color] of Object.entries(REFERENCE[mode])) {
                const ref = oklch(parse(color)) as { l: number }
                const got = theme.lightness[token] as number
                expect(Math.abs(got - ref.l) * 100, token).toBeLessThanOrEqual(2)
            }
        })

        test(`${mode}: neutrals keep the preset's cool tint`, () => {
            const want = oklch(PRESETS[mode].base)?.h ?? Number.NaN
            for (const name of ["--level-1", "--fg-tertiary", "--selected"]) {
                const c = oklch(parse(v(name))) as { h?: number }
                expect(Math.abs((c.h ?? 0) - want), name).toBeLessThanOrEqual(3)
            }
        })

        test(`${mode}: emits every variable index.css reads and does not define itself`, () => {
            const defined = new Set([...css.matchAll(/^\s*(--[a-z0-9-]+):/gm)].map((m) => m[1]))
            const read = [...css.matchAll(/var\((--[a-z0-9-]+)\)/g)].map((m) => m[1] as string)
            const missing = read.filter((name) => !defined.has(name) && !(name in theme.vars))
            expect(missing).toEqual([])
        })
    }
})
