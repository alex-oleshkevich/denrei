import {
    clampChroma,
    formatCss,
    interpolate,
    modeLrgb,
    modeOklab,
    modeOklch,
    modeRgb,
    type Oklch,
    parse,
    useMode as registerMode,
    wcagContrast,
} from "culori/fn"

// The plain "culori" entry registers every color space, twice the code.
registerMode(modeRgb)
registerMode(modeLrgb)
registerMode(modeOklab)
const oklch = registerMode(modeOklch)

/**
 * Theme generator: (base, accent, mode) -> CSS variables.
 *
 *   inputs -> neutral ladder (levels / text / borders) -> semantic tokens -> shadcn variables
 *
 * `base` is the colour of the deepest surface (bg-level-0). Its hue and chroma tint every neutral, its lightness
 * anchors the ladder.
 */

export type ThemeMode = "light" | "dark"

export type ThemeInput = {
    /** CSS colour of the deepest surface; also provides the neutral tint. */
    base: string
    /** CSS colour of the single accent. */
    accent: string
    mode: ThemeMode
}

export type ThemeResult = {
    /** CSS custom properties, `--name` -> value. */
    vars: Record<string, string>
    /** Resolved lightness (OKLCH L, 0..1) per semantic neutral token; used by tests. */
    lightness: Record<string, number>
}

/** Lightness offsets from the base surface, in the direction away from it. */
const LADDER = {
    dark: {
        dir: 1,
        levels: [0, 0.0275, 0.045, 0.058],
        text: [0.761, 0.653, 0.529, 0.438],
        border: [0.158, 0.11],
        selected: 0.136,
        textMax: 0.95,
    },
    light: {
        dir: -1,
        levels: [0, 0.009, 0.031, 0.019],
        text: [0.75, 0.601, 0.481, 0.382],
        border: [0.099, 0.065],
        selected: 0.053,
        textMax: 0.985,
    },
} as const

const MIN_CONTRAST_PRIMARY = 7
const LIGHTNESS_STEP = 0.005
/** WCAG AA is 4.5 for normal-size text; the generator aims a hair above so sRGB hex rounding and axe never dip under. */
const MIN_CONTRAST_TEXT = 4.6
const MIN_CONTRAST_SECONDARY = MIN_CONTRAST_TEXT
/** White on a `--hue-*-solid` fill (avatar initials, project marks): the same margin. */
const MIN_CONTRAST_SOLID = 4.6
/** WCAG non-text contrast is 3 for icons, with the same margin. */
const MIN_CONTRAST_ICON = 3.1
const ICON_HUES = ["green", "amber", "blue", "purple"] as const
export const HUE_ANGLE = {
    red: 25,
    orange: 55,
    amber: 90,
    green: 150,
    teal: 190,
    blue: 245,
    indigo: 279,
    purple: 310,
    pink: 350,
} as const

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

type Lch = { mode: "oklch"; l: number; c: number; h: number }

function toOklch(css: string): Lch {
    const parsed = parse(css)
    if (!parsed) {
        throw new Error(`generateTheme: cannot parse colour "${css}"`)
    }
    const c = oklch(parsed)
    return { mode: "oklch", l: c.l, c: c.c ?? 0, h: c.h ?? 0 }
}

function fmt(color: Oklch, alpha?: number): string {
    const inGamut = clampChroma({ ...color, mode: "oklch" }, "oklch")
    return formatCss(alpha === undefined ? inGamut : { ...inGamut, alpha })
}

function make(l: number, c: number, h: number): Lch {
    return { mode: "oklch", l: clamp(l, 0, 1), c: Math.max(0, c), h }
}

/** Pushes lightness away from `bg` until `ratio` is met against every surface in `surfaces`. */
function ensureContrast(color: Oklch, surfaces: Oklch[], ratio: number, dir: 1 | -1): Oklch {
    let next = color
    for (let i = 0; i < 1 / LIGHTNESS_STEP; i++) {
        const worst = Math.min(
            ...surfaces.map((s) => wcagContrast(clampChroma(next, "oklch"), clampChroma(s, "oklch"))),
        )
        if (worst >= ratio) {
            return next
        }
        next = { ...next, l: clamp(next.l + dir * LIGHTNESS_STEP, 0, 1) }
    }
    return next
}

export function generateTheme(input: ThemeInput): ThemeResult {
    const { mode } = input
    const ladder = LADDER[mode]
    const dir = ladder.dir

    const base = toOklch(input.base)
    const accent = toOklch(input.accent)
    const tint = { c: Math.min(base.c, 0.02), h: base.h }

    // Surfaces: tiny tonal steps.
    const levels = ladder.levels.map((o) => make(base.l + dir * o, tint.c, tint.h))
    const [l0, l1, l2, l3] = levels as [Oklch, Oklch, Oklch, Oklch]

    const border = ladder.border.map((o) => make(base.l + dir * o, tint.c * 1.4, tint.h))
    const selected = make(base.l + dir * ladder.selected, Math.min(accent.c, mode === "dark" ? 0.02 : 0.01), accent.h)

    const onSolid = make(1, 0, 0)
    const brand = ensureContrast(accent, [onSolid], MIN_CONTRAST_TEXT, -1)
    const accentHover = make(brand.l - 0.055, accent.c, accent.h)

    // Hue fills under on-solid text (avatars, project marks): lightness pushed down until white meets AA.
    const hueSolids = Object.entries(HUE_ANGLE).map(
        ([name, angle]) => [name, ensureContrast(make(0.55, 0.075, angle), [onSolid], MIN_CONTRAST_SOLID, -1)] as const,
    )

    // Hue strokes of status icons: unlike the solids, bright enough to tell apart at 1.5px.
    const iconL = mode === "dark" ? 0.8 : 0.7
    const hueIcons = ICON_HUES.map(
        (name) => [name, ensureContrast(make(iconL, 0.16, HUE_ANGLE[name]), levels, MIN_CONTRAST_ICON, dir)] as const,
    )

    // Text: offsets from the base, then forced to AA against the worst surface it sits on. Tertiary is readable text too (meta, descriptions, muted-foreground), so it gets AA; quaternary is for
    // placeholders, disabled and decorative text and stays below it.
    const textL = ladder.text.map((o) => clamp(base.l + dir * o, 0, ladder.textMax))
    const textChroma = [tint.c * 0.4, tint.c * 1.8, tint.c * 1.8, tint.c * 1.5].map((c) => Math.min(c, 0.016))
    const primary = ensureContrast(make(textL[0] ?? 0, textChroma[0] ?? 0, tint.h), levels, MIN_CONTRAST_PRIMARY, dir)
    // Surfaces the index.css rules derive from the levels and the foreground: the active item and a floating surface
    // (menus, sheets: white in light, level-3 in dark) with its 8% band. Secondary and tertiary text sit on all of them.
    const popover = (mode === "light" ? l0 : l3) as Oklch
    const popoverBand = oklch(
        interpolate([clampChroma(popover, "oklch"), clampChroma(primary, "oklch")], "oklch")(0.08),
    )
    const fgSurfaces = [...levels, selected, popoverBand]
    const brandText = ensureContrast(
        make(accent.l + dir * 0.035, accent.c * 0.8, accent.h),
        fgSurfaces,
        MIN_CONTRAST_TEXT,
        dir,
    )
    const text = [
        primary,
        ensureContrast(make(textL[1] ?? 0, textChroma[1] ?? 0, tint.h), fgSurfaces, MIN_CONTRAST_SECONDARY, dir),
        ensureContrast(make(textL[2] ?? 0, textChroma[2] ?? 0, tint.h), fgSurfaces, MIN_CONTRAST_TEXT, dir),
        // Quaternary is NOT a text tier: icons, borders, placeholders and disabled states only (exempt from AA).
        make(textL[3] ?? 0, textChroma[3] ?? 0, tint.h),
    ] as const

    // Hover tint: translucent foreground so it works on every surface.
    const hoverAlpha = mode === "dark" ? 0.06 : 0.05

    // Error is text (destructive button and menu item, field errors), so it is held to AA on every level.
    const error = ensureContrast(make(mode === "dark" ? 0.7 : 0.58, 0.2, 25), levels, MIN_CONTRAST_TEXT, dir)

    const [tp, ts, tt, tq] = text as [Oklch, Oklch, Oklch, Oklch]
    const started = ensureContrast(make(mode === "dark" ? 0.77 : 0.52, 0.105, 76), levels, MIN_CONTRAST_TEXT, dir)
    const urgent = ensureContrast(make(mode === "dark" ? 0.74 : 0.52, 0.13, 20), levels, MIN_CONTRAST_TEXT, dir)
    const elevation =
        mode === "dark"
            ? { medium: "0 4px 24px oklch(0 0 0 / 0.2)", high: "0 7px 32px oklch(0 0 0 / 0.35)" }
            : { medium: "0 3px 12px oklch(0 0 0 / 0.09)", high: "0 7px 24px oklch(0 0 0 / 0.06)" }
    const [bp, bs] = border as [Oklch, Oklch]

    const vars: Record<string, string> = {
        // semantic: surfaces
        "--level-0": fmt(l0),
        "--level-1": fmt(l1),
        "--level-2": fmt(l2),
        "--level-3": fmt(l3),
        // semantic: text
        "--fg-primary": fmt(tp),
        "--fg-secondary": fmt(ts),
        "--fg-tertiary": fmt(tt),
        "--fg-quaternary": fmt(tq),
        // semantic: lines
        "--line-primary": fmt(bp),
        "--line-secondary": fmt(bs),
        "--selected": fmt(selected),
        // semantic: accent
        "--brand": fmt(brand),
        "--brand-hover": fmt(accentHover),
        "--brand-foreground": fmt(onSolid),
        "--brand-text": fmt(brandText),
        // text / icons on saturated solids
        "--on-solid": fmt(onSolid),
        ...Object.fromEntries(hueSolids.map(([name, solid]) => [`--hue-${name}-solid`, fmt(solid)])),
        ...Object.fromEntries(hueIcons.map(([name, icon]) => [`--hue-${name}-icon`, fmt(icon)])),
        "--focus": fmt(accent),
        "--hover": fmt(tp, hoverAlpha),
        "--error": fmt(error),
        // status categories (ui-design §3.3); duplicate shares canceled's color
        "--status-backlog": fmt(tt),
        "--status-unstarted": fmt(ts),
        "--status-started": fmt(started),
        "--status-completed": fmt(accent),
        "--status-canceled": fmt(tq),
        "--urgent": fmt(urgent),
        "--elev-medium": elevation.medium,
        "--elev-high": elevation.high,
        // shadcn variables the primitives use
        "--background": fmt(l0),
        // Floating surfaces sit above the panel: white in light (the panel colour), one step up in dark.
        "--popover": fmt(popover),
        "--border": fmt(bp),
    }

    return {
        vars,
        lightness: {
            "level-0": l0.l,
            "level-1": l1.l,
            "level-2": l2.l,
            "level-3": l3.l,
            "fg-primary": tp.l,
            "fg-secondary": ts.l,
            "fg-tertiary": tt.l,
            "fg-quaternary": tq.l,
            "line-primary": bp.l,
            "line-secondary": bs.l,
            selected: selected.l,
        },
    }
}

export const PRESETS = {
    light: { base: "oklch(0.997 0.0005 254)", accent: "oklch(54.6% 0.245 262.881)", mode: "light" },
    dark: { base: "oklch(0.19 0.0042 254)", accent: "oklch(54.6% 0.245 262.881)", mode: "dark" },
} as const satisfies Record<ThemeMode, ThemeInput>
