import css from "@denrei/kit/index.css?raw"
import { FONT_SIZE_TOKENS } from "@denrei/kit/lib/utils"
import { isShadcnFile } from "@denrei/kit/theme/shadcn-files"
import { describe, expect, test } from "vitest"

/**
 * Typography guard: every font size comes from the semantic scale in index.css (text-meta, text-ui, text-heading).
 * Fails on arbitrary sizes (`text-[13px]`, `text-[0.8rem]`), Tailwind's removed default sizes (`text-sm`, `text-xl`, …)
 * and inline `fontSize` styles, and keeps cn()'s merge config in sync with the CSS tokens. Installed shadcn files are skipped.
 */
const allSources = import.meta.glob<string>(
    [
        "../**/*.{ts,tsx}",
        "!../**/*.test.{ts,tsx}",
        "../../../packages/kit/src/**/*.{ts,tsx}",
        "!../../../packages/kit/src/**/*.test.{ts,tsx}",
    ],
    {
        query: "?raw",
        import: "default",
        eager: true,
    },
)
const sources = Object.entries(allSources).filter(([file]) => !isShadcnFile(file))

const FORBIDDEN = [
    // arbitrary font sizes: text-[13px], text-[0.8rem], text-[0.9em], text-[length:…]
    /(?<![\w-])text-\[(?:length:)?-?[\d.]+(?:px|rem|em|%|vw|vh)\]/,
    /(?<![\w-])text-\[length:/,
    // Tailwind's default sizes, removed in index.css
    /(?<![\w-])text-(?:xs|sm|base|lg|xl|[2-9]xl)(?![\w-])/,
]
/** Installed shadcn components keep their own size names; index.css maps them onto the scale. */
const SHADCN_SIZES = ["xs", "sm", "base"]
/** Inline font sizes in JSX styles. */
const INLINE_FONT_SIZE = /\bfontSize\s*:/

describe("typography tokens", () => {
    test("scans the source tree", () => {
        expect(sources.map(([file]) => file)).toContain("../../../packages/kit/src/components/ui/button.stories.tsx")
    })

    test("no arbitrary or removed font-size classes in src", () => {
        const offenders: string[] = []
        for (const [file, text] of sources) {
            text.split("\n").forEach((line, i) => {
                const inline = file.endsWith(".tsx") && INLINE_FONT_SIZE.test(line)
                if (inline || FORBIDDEN.some((re) => re.test(line))) {
                    offenders.push(`${file}:${i + 1}: ${line.trim()}`)
                }
            })
        }
        expect(offenders, "use a semantic text-* token from index.css").toEqual([])
    })

    test("index.css defines exactly the tokens cn() merges", () => {
        // --text-color-* is Tailwind's text-colour namespace (not a font size): skip it.
        const defined = [...css.matchAll(/^\s*--text-([a-z0-9-]+):/gm)]
            .map((m) => m[1] as string)
            .filter((name) => !name.includes("--") && !name.startsWith("color-"))
        expect(css).toMatch(/--text-\*:\s*initial;/)
        expect(defined.sort()).toEqual([...FONT_SIZE_TOKENS, ...SHADCN_SIZES].sort())
    })
})
