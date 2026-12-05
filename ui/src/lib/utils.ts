import { type ClassValue, clsx } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

export const FONT_SIZE_TOKENS = ["meta", "ui", "body", "heading", "subtitle", "title", "glyph-xs"] as const

/** `text-ui` would read as a text colour and drop the `text-fg-*` before it, unless the merge engine knows the custom scale. */
const merge = extendTailwindMerge({
    extend: {
        classGroups: {
            "font-size": [{ text: [...FONT_SIZE_TOKENS] }],
        },
    },
})

export function cn(...inputs: ClassValue[]): string {
    return merge(clsx(inputs))
}
