// Neither part may hold "[", so a failed match stops at the next "[[" and hostile bodies parse in linear time.
export const REFERENCE_TOKEN = /^\[\[([^[\]\s:]+):([^[\]\s]+)\]\]/

export const SAFE_LINK = /^(?:https?|mailto):/i

export const referenceTokenizer = {
    name: "reference",
    level: "inline" as const,
    start: (src: string) => src.indexOf("[["),
    tokenize: (src: string) => {
        const match = REFERENCE_TOKEN.exec(src)
        if (!match) return undefined
        return { type: "reference", raw: match[0], kind: match[1], id: match[2] }
    },
}

const MAX_INLINE_MARKERS = 500
const MAX_LINE_PREFIX = 100
const FENCE = /^ {0,3}(?:```[^`]*|~~~.*)$/
const BLOCK_START = /^ {0,3}(?:[-*+]|1[.)]|#{1,6})\s+\S/
const LINE_PREFIX = /^(?:[\s>]|[-*+]\s|\d+[.)]\s)*/
const INLINE_MARKER = /[*_[]/g

// marked's emphasis and nesting rules take quadratic time, so such a body opens as plain text.
// shortcut: counts markers per paragraph, so a list of hundreds of bold items without blank lines is flagged too.
export function isTooNested(markdown: string) {
    let markers = 0
    let isInFence = false
    for (const line of markdown.split("\n")) {
        if (FENCE.test(line)) isInFence = !isInFence
        if (isInFence) continue
        if ((LINE_PREFIX.exec(line)?.[0].length ?? 0) > MAX_LINE_PREFIX) return true
        if (!line.trim() || BLOCK_START.test(line)) markers = 0
        markers += line.match(INLINE_MARKER)?.length ?? 0
        if (markers > MAX_INLINE_MARKERS) return true
    }
    return false
}
