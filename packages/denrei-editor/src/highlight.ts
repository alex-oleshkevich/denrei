import type { HighlighterCore, ThemedToken } from "shiki/core"

export const MAX_HIGHLIGHT_CHARS = 20000
export const TOKEN_CLASS = "code-token"

const LIGHT_THEME = "github-light-high-contrast"
const DARK_THEME = "github-dark-dimmed"

const THEMES = {
    light: () => import("shiki/themes/github-light-high-contrast.mjs"),
    dark: () => import("shiki/themes/github-dark-dimmed.mjs"),
}

const typescript = () => import("shiki/langs/typescript.mjs")
const javascript = () => import("shiki/langs/javascript.mjs")
const python = () => import("shiki/langs/python.mjs")
const shell = () => import("shiki/langs/shellscript.mjs")
const yaml = () => import("shiki/langs/yaml.mjs")
const markdown = () => import("shiki/langs/markdown.mjs")
const rust = () => import("shiki/langs/rust.mjs")

export const CODE_LANGUAGES = [
    "bash",
    "css",
    "diff",
    "go",
    "html",
    "javascript",
    "json",
    "markdown",
    "python",
    "rust",
    "sql",
    "toml",
    "tsx",
    "typescript",
    "yaml",
]

const LANGUAGES: Record<string, () => Promise<unknown>> = {
    ts: typescript,
    typescript,
    tsx: () => import("shiki/langs/tsx.mjs"),
    js: javascript,
    javascript,
    json: () => import("shiki/langs/json.mjs"),
    rust,
    rs: rust,
    sql: () => import("shiki/langs/sql.mjs"),
    bash: shell,
    sh: shell,
    shell,
    python,
    py: python,
    go: () => import("shiki/langs/go.mjs"),
    yaml,
    yml: yaml,
    toml: () => import("shiki/langs/toml.mjs"),
    css: () => import("shiki/langs/css.mjs"),
    html: () => import("shiki/langs/html.mjs"),
    markdown,
    md: markdown,
    diff: () => import("shiki/langs/diff.mjs"),
}

let highlighter: HighlighterCore | undefined
let pending: Promise<HighlighterCore> | undefined

function createHighlighter() {
    pending ??= Promise.all([import("shiki/core"), import("shiki/engine/javascript")]).then(
        async ([{ createHighlighterCore }, { createJavaScriptRegexEngine }]) => {
            highlighter = await createHighlighterCore({
                themes: [THEMES.light(), THEMES.dark()],
                langs: [],
                engine: createJavaScriptRegexEngine(),
            })
            return highlighter
        },
    )
    return pending
}

export async function ready(language: string | null | undefined) {
    const load = language ? LANGUAGES[language.toLowerCase()] : undefined
    if (!load) return false
    const loaded = await createHighlighter()
    await loaded.loadLanguage(load() as Promise<never>)
    return true
}

export function tokenize(code: string, language: string): ThemedToken[][] | undefined {
    if (!highlighter || code.length > MAX_HIGHLIGHT_CHARS) return undefined
    try {
        return highlighter.codeToTokens(code, {
            lang: language.toLowerCase(),
            themes: { light: LIGHT_THEME, dark: DARK_THEME },
            defaultColor: false,
        }).tokens
    } catch {
        return undefined
    }
}

export type TokenRange = { from: number; to: number; light: string; dark: string }

export function colorRanges(code: string, language: string) {
    const lightForeground = highlighter?.getTheme(LIGHT_THEME).fg.toLowerCase()
    const darkForeground = highlighter?.getTheme(DARK_THEME).fg.toLowerCase()
    const ranges: TokenRange[] = []
    for (const token of tokenize(code, language)?.flat() ?? []) {
        const light = token.htmlStyle?.["--shiki-light"]
        const dark = token.htmlStyle?.["--shiki-dark"]
        if (!light || !dark) continue
        if (light.toLowerCase() === lightForeground && dark.toLowerCase() === darkForeground) continue
        const range = { from: token.offset, to: token.offset + token.content.length, light, dark }
        const last = ranges.at(-1)
        if (last && last.to === range.from && last.light === light && last.dark === dark) last.to = range.to
        else ranges.push(range)
    }
    return ranges
}
