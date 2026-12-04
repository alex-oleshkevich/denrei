import { type ClassValue, clsx } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

/** The semantic type scale of index.css (Tailwind's default size names are removed there). */
export const FONT_SIZE_TOKENS = ["meta", "ui", "heading", "subtitle", "title", "glyph-xs"] as const

/**
 * The type scale in index.css is a custom name, so the merge engine has to know it: otherwise
 * `text-ui` reads as a text colour and drops the `text-fg-*` before it.
 */
const merge = extendTailwindMerge({
    extend: {
        classGroups: {
            "font-size": [{ text: [...FONT_SIZE_TOKENS] }],
        },
    },
})

/** Joins class names; a later Tailwind class wins over an earlier one of the same group. */
export function cn(...inputs: ClassValue[]): string {
    return merge(clsx(inputs))
}
