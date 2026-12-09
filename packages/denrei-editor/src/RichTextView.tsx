// biome-ignore-all lint/suspicious/noArrayIndexKey: parsed markdown has no identity beyond position
import { ChevronRight } from "lucide-react"
import { Marked, type MarkedToken, type Token, type Tokens } from "marked"
import { type CSSProperties, Fragment, type ReactNode, useEffect, useMemo, useState } from "react"
import type { ThemedToken } from "shiki/core"
import { Callout } from "./Callout"
import { CodeBlockFrame } from "./CodeBlockFrame"
import { COLOR_CODE_CLASS, COLOR_CODE_VAR, isColor } from "./color"
import { EmbedBlock } from "./EmbedBlock"
import { ready, TOKEN_CLASS, tokenize } from "./highlight"
import { MediaBlock } from "./MediaBlock"
import { MermaidDiagram } from "./MermaidDiagram"
import { referenceElement } from "./ReferenceChip"
import {
    type BlockLexer,
    calloutTokenizer,
    detailsTokenizer,
    embedTokenizer,
    isTooNested,
    mediaTokenizer,
    referenceTokenizer,
    SAFE_LINK,
} from "./syntax"
import type { RenderReference, ResolveFile } from "./types"

export type RichTextViewProps = {
    markdown: string
    renderReference?: RenderReference
    resolveFile?: ResolveFile
    variant?: "doc" | "compact"
    empty?: ReactNode
}

const MAX_RENDER_DEPTH = 50

// An own instance: @tiptap/markdown registers its tokenizers on the shared `marked` once the editor loads.
const parser = new Marked({
    gfm: true,
    extensions: [
        { ...referenceTokenizer, tokenizer: referenceTokenizer.tokenize },
        { ...mediaTokenizer, tokenizer: mediaTokenizer.tokenize },
        { ...embedTokenizer, tokenizer: embedTokenizer.tokenize },
        {
            ...calloutTokenizer,
            tokenizer(this: { lexer: BlockLexer }, src: string) {
                return calloutTokenizer.tokenize(src, this.lexer)
            },
        },
        {
            ...detailsTokenizer,
            tokenizer(this: { lexer: BlockLexer }, src: string) {
                return detailsTokenizer.tokenize(src, this.lexer)
            },
        },
    ],
})

function HighlightedCode({ code, language }: { code: string; language: string | undefined }) {
    const [lines, setLines] = useState<ThemedToken[][]>()

    useEffect(() => {
        let isCurrent = true
        ready(language).then((isReady) => {
            if (isCurrent && isReady && language) setLines(tokenize(code, language))
        })
        return () => {
            isCurrent = false
        }
    }, [code, language])

    if (!lines) return <>{code}</>

    return lines.map((line, row) => (
        <Fragment key={row}>
            {row > 0 && "\n"}
            {line.map((token, column) => (
                <span key={column} className={TOKEN_CLASS} style={token.htmlStyle as CSSProperties}>
                    {token.content}
                </span>
            ))}
        </Fragment>
    ))
}

function inline(tokens: Token[], renderReference: RenderReference | undefined, depth: number): ReactNode[] {
    if (depth > MAX_RENDER_DEPTH) return tokens.map((token) => token.raw)

    return tokens.map((generic, key) => {
        if (generic.type === "reference") {
            return (
                <Fragment key={key}>
                    {referenceElement({ kind: generic.kind, id: generic.id }, renderReference)}
                </Fragment>
            )
        }

        const token = generic as MarkedToken
        switch (token.type) {
            case "strong":
                return <strong key={key}>{inline(token.tokens, renderReference, depth + 1)}</strong>
            case "em":
                return <em key={key}>{inline(token.tokens, renderReference, depth + 1)}</em>
            case "del":
                return <s key={key}>{inline(token.tokens, renderReference, depth + 1)}</s>
            case "codespan":
                return isColor(token.text) ? (
                    <code
                        key={key}
                        className={COLOR_CODE_CLASS}
                        style={{ [COLOR_CODE_VAR]: token.text.trim() } as CSSProperties}
                    >
                        {token.text}
                    </code>
                ) : (
                    <code key={key}>{token.text}</code>
                )
            case "br":
                return <br key={key} />
            case "link":
                return SAFE_LINK.test(token.href) ? (
                    <a key={key} href={token.href} target="_blank" rel="noopener noreferrer nofollow">
                        {inline(token.tokens, renderReference, depth + 1)}
                    </a>
                ) : (
                    inline(token.tokens, renderReference, depth + 1)
                )
            case "escape":
            case "image":
                return token.text
            case "checkbox":
            case "html":
                return null
            case "text":
                return token.tokens ? inline(token.tokens, renderReference, depth + 1) : token.text
            default:
                return token.raw
        }
    })
}

function blocks(
    tokens: Token[],
    renderReference: RenderReference | undefined,
    resolveFile: ResolveFile | undefined,
    depth: number,
): ReactNode[] {
    if (depth > MAX_RENDER_DEPTH) return tokens.map((token, key) => <p key={key}>{token.raw}</p>)

    return tokens.map((generic, key) => {
        if (generic.type === "media") {
            return (
                <div key={key} data-slot="media-block" className="my-2">
                    <MediaBlock fileId={generic.fileId} name={generic.name} resolveFile={resolveFile} />
                </div>
            )
        }

        if (generic.type === "embed") {
            return (
                <div key={key} data-slot="media-block" className="my-2">
                    <EmbedBlock url={generic.url} />
                </div>
            )
        }

        if (generic.type === "callout") {
            return (
                <div key={key} className="my-2">
                    <Callout kind={generic.kind}>
                        {blocks(generic.tokens ?? [], renderReference, resolveFile, depth + 1)}
                    </Callout>
                </div>
            )
        }

        if (generic.type === "details") {
            return (
                <details key={key} data-slot="toggle">
                    <summary>
                        <ChevronRight />
                        {generic.summary}
                    </summary>
                    <div>{blocks(generic.tokens ?? [], renderReference, resolveFile, depth + 1)}</div>
                </details>
            )
        }

        const token = generic as MarkedToken
        switch (token.type) {
            case "heading": {
                const Heading = `h${Math.min(token.depth, 3)}` as "h1" | "h2" | "h3"
                return <Heading key={key}>{inline(token.tokens, renderReference, depth + 1)}</Heading>
            }
            case "paragraph":
            case "text":
                return <p key={key}>{inline(token.tokens ?? [token], renderReference, depth + 1)}</p>
            case "blockquote":
                return (
                    <blockquote key={key}>{blocks(token.tokens, renderReference, resolveFile, depth + 1)}</blockquote>
                )
            case "code":
                if (token.lang === "mermaid") {
                    return (
                        <div key={key} className="my-2">
                            <MermaidDiagram source={token.text} />
                        </div>
                    )
                }
                return (
                    <div key={key} className="my-2">
                        <CodeBlockFrame code={token.text} language={token.lang}>
                            <code>
                                <HighlightedCode code={token.text} language={token.lang} />
                            </code>
                        </CodeBlockFrame>
                    </div>
                )
            case "hr":
                return <hr key={key} />
            case "table": {
                const cell = (cellToken: Tokens.TableCell, Tag: "th" | "td", column: number) => (
                    <Tag key={column} style={{ textAlign: cellToken.align ?? undefined }}>
                        {inline(cellToken.tokens, renderReference, depth + 1)}
                    </Tag>
                )
                return (
                    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must take keyboard focus
                    <section key={key} className="tableWrapper" aria-label="Table" tabIndex={0}>
                        <table>
                            <thead>
                                <tr>{token.header.map((head, column) => cell(head, "th", column))}</tr>
                            </thead>
                            <tbody>
                                {token.rows.map((row, index) => (
                                    <tr key={index}>{row.map((body, column) => cell(body, "td", column))}</tr>
                                ))}
                            </tbody>
                        </table>
                    </section>
                )
            }
            case "list": {
                const List = token.ordered ? "ol" : "ul"
                const isTaskList = token.items.some((item) => item.task)
                return (
                    <List key={key} start={token.start || undefined} data-type={isTaskList ? "taskList" : undefined}>
                        {token.items.map((item, index) =>
                            item.task ? (
                                <li key={index} data-checked={item.checked}>
                                    <label>
                                        <input
                                            type="checkbox"
                                            checked={item.checked}
                                            readOnly
                                            tabIndex={-1}
                                            aria-label={item.checked ? "Done" : "Not done"}
                                        />
                                    </label>
                                    <div>{blocks(item.tokens, renderReference, resolveFile, depth + 1)}</div>
                                </li>
                            ) : (
                                <li key={index}>{blocks(item.tokens, renderReference, resolveFile, depth + 1)}</li>
                            ),
                        )}
                    </List>
                )
            }
            case "html":
                return <p key={key}>{token.text}</p>
            case "space":
            case "checkbox":
            case "def":
                return null
            default:
                return <p key={key}>{token.raw}</p>
        }
    })
}

export function RichTextView({ markdown, renderReference, resolveFile, variant = "doc", empty }: RichTextViewProps) {
    const tokens = useMemo(() => {
        if (isTooNested(markdown)) return undefined
        // marked recurses once per nesting level, so a depth the check lets through can still throw RangeError.
        try {
            return parser.lexer(markdown)
        } catch {
            return undefined
        }
    }, [markdown])

    let content: ReactNode = empty
    if (markdown.trim()) content = tokens ? blocks(tokens, renderReference, resolveFile, 0) : <p>{markdown}</p>

    return (
        <div data-slot="rich-text" data-variant={variant} className="min-w-0">
            {content}
        </div>
    )
}
