// biome-ignore-all lint/suspicious/noArrayIndexKey: parsed markdown has no identity beyond position
import { Marked, type MarkedToken, type Token } from "marked"
import { Fragment, type ReactNode, useMemo } from "react"
import { referenceElement } from "./ReferenceChip"
import { isTooNested, referenceTokenizer, SAFE_LINK } from "./syntax"
import type { RenderReference } from "./types"

export type RichTextViewProps = {
    markdown: string
    renderReference?: RenderReference
    variant?: "doc" | "compact"
    empty?: ReactNode
}

const MAX_RENDER_DEPTH = 50

// An own instance: @tiptap/markdown registers its tokenizers on the shared `marked` once the editor loads.
const parser = new Marked({
    gfm: true,
    extensions: [{ ...referenceTokenizer, tokenizer: referenceTokenizer.tokenize }],
})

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
                return <code key={key}>{token.text}</code>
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

function blocks(tokens: Token[], renderReference: RenderReference | undefined, depth: number): ReactNode[] {
    if (depth > MAX_RENDER_DEPTH) return tokens.map((token, key) => <p key={key}>{token.raw}</p>)

    return tokens.map((generic, key) => {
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
                return <blockquote key={key}>{blocks(token.tokens, renderReference, depth + 1)}</blockquote>
            case "code":
                return (
                    <pre key={key}>
                        <code>{token.text}</code>
                    </pre>
                )
            case "hr":
                return <hr key={key} />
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
                                    <div>{blocks(item.tokens, renderReference, depth + 1)}</div>
                                </li>
                            ) : (
                                <li key={index}>{blocks(item.tokens, renderReference, depth + 1)}</li>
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

export function RichTextView({ markdown, renderReference, variant = "doc", empty }: RichTextViewProps) {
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
    if (markdown.trim()) content = tokens ? blocks(tokens, renderReference, 0) : <p>{markdown}</p>

    return (
        <div data-slot="rich-text" data-variant={variant} className="min-w-0">
            {content}
        </div>
    )
}
