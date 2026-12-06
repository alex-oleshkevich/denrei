import { isShadcnFile } from "@denrei/kit/theme/shadcn-files"
import { describe, expect, test } from "vitest"

/**
 * Colour-token guard: components never hold raw colours. Fails on hex colours in class-like strings and colour style
 * keys, rgb()/hsl()/oklch()/lch() literals, Tailwind palette classes (`bg-red-500`, `text-white`, `bg-black/10`) and
 * arbitrary colour classes (`bg-[#fff]`). Everything comes from the tokens in index.css / theme/generate.ts. Installed shadcn files are skipped.
 */
const allSources = import.meta.glob<string>(
    [
        "../**/*.{ts,tsx}",
        "!../**/*.test.{ts,tsx}",
        "!../theme/**",
        "../../../packages/kit/src/**/*.{ts,tsx}",
        "!../../../packages/kit/src/**/*.test.{ts,tsx}",
        "!../../../packages/kit/src/theme/**",
    ],
    {
        query: "?raw",
        import: "default",
        eager: true,
    },
)
const sources = Object.entries(allSources).filter(([file]) => !isShadcnFile(file))

const PALETTE =
    "red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone"
const UTILITY = "bg|text|border|ring|fill|stroke|outline|from|to|via|divide|decoration|shadow|accent|caret"

const RULES: { name: string; re: RegExp }[] = [
    { name: "colour function literal", re: /(?<![\w-])(?:rgba?|hsla?|oklch|oklab|lch|lab)\(/ },
    {
        name: "Tailwind palette class",
        re: new RegExp(`(?<![\\w-])(?:${UTILITY})-(?:(?:${PALETTE})-\\d{2,3}|black|white)(?![\\w-]|\\.\\w)`),
    },
    { name: "arbitrary colour class", re: /(?<![\w-])[a-z-]+-\[(?:#|rgb|hsl|oklch|lch|lab|oklab)/ },
    // hex inside a class-like string (contains a utility with a dash) or after a colour style key
    { name: "hex colour in class string", re: /["'`][^"'`]*[a-z]-(?:\[[^\]"'`]*)?#[0-9a-fA-F]{3,8}\b[^"'`]*["'`]/ },
    {
        name: "hex colour in style",
        re: /\b(?:color|background(?:Color)?|fill|stroke|border(?:\w*Color)?|outlineColor)\s*:\s*["'`]#[0-9a-fA-F]{3,8}\b/,
    },
]

describe("colour tokens", () => {
    test("scans the source tree", () => {
        expect(sources.map(([file]) => file)).toContain("../../../packages/kit/src/components/ui/button.stories.tsx")
    })

    test("no raw colours outside src/theme", () => {
        const offenders: string[] = []
        for (const [file, text] of sources) {
            text.split("\n").forEach((line, i) => {
                for (const { name, re } of RULES) {
                    if (re.test(line)) offenders.push(`${file}:${i + 1}: ${name}: ${line.trim()}`)
                }
            })
        }
        expect(offenders, "use a colour token from index.css (text-fg-primary, bg-panel, text-brand, …)").toEqual([])
    })
})
