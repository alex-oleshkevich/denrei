import type { Token } from "marked"
import { parseEmbed } from "./embed"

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

const MEDIA_TOKEN =
    /^!\[([^\]\n]*)\]\(file:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\)[ \t]*(?:\n|$)/i

export const mediaTokenizer = {
    name: "media",
    level: "block" as const,
    start: (src: string) => src.search(/^!\[/m),
    tokenize: (src: string) => {
        const match = MEDIA_TOKEN.exec(src)
        if (!match) return undefined
        return { type: "media", raw: match[0], name: match[1], fileId: match[2]?.toLowerCase() }
    },
}

export type BlockLexer = { blockTokens: (src: string) => Token[] }

const EMBED_TOKEN = /^(https:\/\/[^\s<>]+)[ \t]*(?:\n|$)/

export const embedTokenizer = {
    name: "embed",
    level: "block" as const,
    start: (src: string) => src.search(/^https:\/\//m),
    tokenize: (src: string) => {
        const match = EMBED_TOKEN.exec(src)
        if (!match?.[1] || !parseEmbed(match[1])) return undefined
        return { type: "embed", raw: match[0], url: match[1] }
    },
}

export const CALLOUT_KINDS = ["note", "tip", "warning", "caution"] as const
export type CalloutKind = (typeof CALLOUT_KINDS)[number]

const CALLOUT_TOKEN = /^ {0,3}>[ \t]*\[!(NOTE|TIP|WARNING|CAUTION)\][ \t]*(?:\n {0,3}>.*)*(?:\n|$)/
const CALLOUT_QUOTE = /^ {0,3}> ?/

export const calloutTokenizer = {
    name: "callout",
    level: "block" as const,
    start: (src: string) => src.search(/^ {0,3}>[ \t]*\[!(?:NOTE|TIP|WARNING|CAUTION)\]/m),
    tokenize: (src: string, lexer: BlockLexer) => {
        const match = CALLOUT_TOKEN.exec(src)
        if (!match) return undefined
        const body = match[0]
            .split("\n")
            .slice(1)
            .map((line) => line.replace(CALLOUT_QUOTE, ""))
            .join("\n")
        return { type: "callout", raw: match[0], kind: match[1]?.toLowerCase(), tokens: lexer.blockTokens(body) }
    },
}

const DETAILS_OPEN = /^<details>\n<summary>([^<\n]*)<\/summary>\n/
const HTML_ESCAPES: Record<string, string> = { "&lt;": "<", "&amp;": "&" }

const TEXT_ENTITIES: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&amp;": "&" }

export const decodeTextEntities = (text: string) =>
    text.replace(/&(?:lt|gt|amp);/g, (entity) => TEXT_ENTITIES[entity] ?? entity)

export const escapeSummary = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;")

export const detailsTokenizer = {
    name: "details",
    level: "block" as const,
    start: (src: string) => src.search(/^<details>\n<summary>/m),
    tokenize: (src: string, lexer: BlockLexer) => {
        const open = DETAILS_OPEN.exec(src)
        if (!open) return undefined
        const lines = src.slice(open[0].length).split("\n")
        let depth = 1
        const end = lines.findIndex((line) => {
            if (line === "<details>") depth++
            else if (line === "</details>") depth--
            return depth === 0
        })
        if (end < 0) return undefined
        return {
            type: "details",
            raw: src.slice(0, open[0].length + lines.slice(0, end + 1).join("\n").length + 1),
            summary: (open[1] ?? "").replace(/&lt;|&amp;/g, (entity) => HTML_ESCAPES[entity] ?? entity),
            tokens: lexer.blockTokens(lines.slice(0, end).join("\n")),
        }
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
