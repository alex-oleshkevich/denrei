import { type ClassValue, clsx } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

/** The semantic type scale of index.css (Tailwind's default size names are removed there). */
export const FONT_SIZE_TOKENS = ["meta", "ui", "heading"] as const

/**
 * The type scale and shadows in index.css are custom names, so the merge engine has to know them: otherwise
 * `text-ui` reads as a text colour and drops the `text-fg-*` before it.
 */
const merge = extendTailwindMerge({
    extend: {
        classGroups: {
            "font-size": [{ text: [...FONT_SIZE_TOKENS] }],
            shadow: [{ shadow: ["medium", "high", "card"] }],
        },
    },
})

/** Joins class names; a later Tailwind class wins over an earlier one of the same group. */
export function cn(...inputs: ClassValue[]): string {
    return merge(clsx(inputs))
}
