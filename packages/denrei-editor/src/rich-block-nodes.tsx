import { Node } from "@tiptap/core"
import { CodeBlock } from "@tiptap/extension-code-block"
import { Details, DetailsContent, DetailsSummary } from "@tiptap/extension-details"
import { renderTableToMarkdown, Table, TableCell, TableHeader, TableRow, TableView } from "@tiptap/extension-table"
import { Plugin } from "@tiptap/pm/state"
import {
    NodeViewContent,
    type NodeViewProps,
    NodeViewWrapper,
    ReactNodeViewRenderer,
    type ReactNodeViewRendererOptions,
} from "@tiptap/react"
import { useCallback, useEffect, useState } from "react"
import { Callout } from "./Callout"
import { CodeBlockFrame } from "./CodeBlockFrame"
import { MermaidDiagram } from "./MermaidDiagram"
import { type BlockLexer, type CalloutKind, calloutTokenizer, detailsTokenizer, escapeSummary } from "./syntax"

const QUOTE_PREFIX = ">"
const MERMAID_LANGUAGE = "mermaid"
const MERMAID_DEBOUNCE_MS = 300
const CHEVRON_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>'

// Typing inside the block changes only its content, which ProseMirror owns, so the React view needs no render.
const renderOnAttrsChange: NonNullable<ReactNodeViewRendererOptions["update"]> = ({
    oldNode,
    newNode,
    updateProps,
}) => {
    if (oldNode.type !== newNode.type) return false
    if (oldNode.attrs.kind !== newNode.attrs.kind || oldNode.attrs.language !== newNode.attrs.language) updateProps()
    return true
}

function CalloutView({ node, updateAttributes }: NodeViewProps) {
    const onKindChange = useCallback((kind: CalloutKind) => updateAttributes({ kind }), [updateAttributes])

    return (
        <NodeViewWrapper>
            <Callout kind={node.attrs.kind} onKindChange={onKindChange}>
                <NodeViewContent />
            </Callout>
        </NodeViewWrapper>
    )
}

function MermaidView({ node, editor, getPos, updateAttributes }: NodeViewProps) {
    const getCode = useCallback(() => editor.state.doc.nodeAt(getPos() ?? 0)?.textContent ?? "", [editor, getPos])
    const onLanguageChange = useCallback(
        (language: string | null) => updateAttributes({ language }),
        [updateAttributes],
    )
    const [source, setSource] = useState(node.textContent)
    const [isEditing, setIsEditing] = useState(false)

    useEffect(() => {
        let timer: ReturnType<typeof setTimeout>
        const onUpdate = () => {
            clearTimeout(timer)
            timer = setTimeout(() => setSource(getCode()), MERMAID_DEBOUNCE_MS)
        }
        const syncEditing = () => {
            const start = getPos() ?? 0
            const { from } = editor.state.selection
            setIsEditing(
                editor.isFocused && from > start && from < start + (editor.state.doc.nodeAt(start)?.nodeSize ?? 0),
            )
        }
        const leaveEditing = () => setIsEditing(false)
        editor.on("update", onUpdate)
        editor.on("selectionUpdate", syncEditing)
        editor.on("focus", syncEditing)
        editor.on("blur", leaveEditing)
        syncEditing()
        return () => {
            clearTimeout(timer)
            editor.off("update", onUpdate)
            editor.off("selectionUpdate", syncEditing)
            editor.off("focus", syncEditing)
            editor.off("blur", leaveEditing)
        }
    }, [editor, getPos, getCode])

    useEffect(() => {
        if (isEditing) editor.commands.focus()
    }, [isEditing, editor])

    const edit = () => {
        if (editor.isEditable)
            editor
                .chain()
                .focus()
                .setTextSelection((getPos() ?? 0) + 1)
                .run()
    }

    return (
        <NodeViewWrapper>
            {!isEditing && (
                // biome-ignore lint/a11y/noStaticElementInteractions: the diagram opens its source on click or Enter
                <div
                    className="press-row"
                    tabIndex={editor.isEditable ? 0 : undefined}
                    onClick={edit}
                    onKeyDown={(event) => event.key === "Enter" && edit()}
                >
                    {source.trim() ? (
                        <MermaidDiagram source={source} />
                    ) : (
                        <p className="min-h-16 text-muted-foreground text-sm">Empty diagram</p>
                    )}
                </div>
            )}
            <div hidden={!isEditing}>
                <CodeBlockFrame code={getCode} language={node.attrs.language} onLanguageChange={onLanguageChange}>
                    <NodeViewContent<"code"> as="code" />
                </CodeBlockFrame>
            </div>
        </NodeViewWrapper>
    )
}

function PlainCodeView({ node, editor, getPos, updateAttributes }: NodeViewProps) {
    const getCode = useCallback(() => editor.state.doc.nodeAt(getPos() ?? 0)?.textContent ?? "", [editor, getPos])
    const onLanguageChange = useCallback(
        (language: string | null) => updateAttributes({ language }),
        [updateAttributes],
    )

    return (
        <NodeViewWrapper>
            <CodeBlockFrame code={getCode} language={node.attrs.language} onLanguageChange={onLanguageChange}>
                <NodeViewContent<"code"> as="code" />
            </CodeBlockFrame>
        </NodeViewWrapper>
    )
}

function CodeBlockView(props: NodeViewProps) {
    return props.node.attrs.language === MERMAID_LANGUAGE ? <MermaidView {...props} /> : <PlainCodeView {...props} />
}

const tiptapTokenizer =
    (tokenizer: { tokenize: (src: string, lexer: BlockLexer) => unknown }) =>
    (src: string, _tokens: unknown, helpers: BlockLexer) =>
        tokenizer.tokenize(src, helpers)

export const callout = Node.create({
    name: "callout",
    group: "block",
    content: "block+",
    defining: true,

    addAttributes() {
        return { kind: { default: "note" } }
    },

    parseHTML() {
        return [{ tag: "div[data-callout]" }]
    },

    renderHTML({ node }) {
        return ["div", { "data-callout": node.attrs.kind }, 0]
    },

    addNodeView() {
        return ReactNodeViewRenderer(CalloutView, { update: renderOnAttrsChange })
    },

    markdownTokenizer: {
        ...calloutTokenizer,
        tokenize: tiptapTokenizer(calloutTokenizer) as never,
    },

    parseMarkdown: (token, helpers) => {
        const children = helpers.parseChildren(token.tokens ?? [])
        return helpers.createNode("callout", { kind: token.kind }, children.length ? children : [{ type: "paragraph" }])
    },

    renderMarkdown: (node, helpers) => {
        const body = helpers
            .renderChildren(node.content ?? [], "\n\n")
            .split("\n")
            .map((line) => (line ? `${QUOTE_PREFIX} ${line}` : QUOTE_PREFIX))
        return [`${QUOTE_PREFIX} [!${String(node.attrs?.kind).toUpperCase()}]`, ...body].join("\n")
    },
})

export const toggle = [
    Details.configure({
        renderToggleButton: ({ element, isOpen }) => {
            element.setAttribute("aria-label", isOpen ? "Collapse details content" : "Expand details content")
            element.classList.add("press-shrink")
            if (!element.firstElementChild) element.innerHTML = CHEVRON_SVG
        },
    }).extend({
        addProseMirrorPlugins() {
            return [
                new Plugin({
                    props: {
                        // Inside the contenteditable, ProseMirror consumes Enter and Space before the button can click.
                        // The toggle click makes tiptap refocus the editor on the next frame, which would take focus from the button.
                        handleDOMEvents: {
                            keydown: (_view, event) => {
                                const button = event.target instanceof HTMLButtonElement ? event.target : null
                                if (
                                    !button?.closest("[data-type=details]") ||
                                    (event.key !== "Enter" && event.key !== " ")
                                )
                                    return false
                                event.preventDefault()
                                button.click()
                                requestAnimationFrame(() => button.focus())
                                return true
                            },
                        },
                    },
                }),
            ]
        },

        markdownTokenizer: { ...detailsTokenizer, tokenize: tiptapTokenizer(detailsTokenizer) as never },

        parseMarkdown: (token, helpers) => {
            const children = helpers.parseChildren(token.tokens ?? [])
            return helpers.createNode("details", undefined, [
                helpers.createNode(
                    "detailsSummary",
                    undefined,
                    token.summary ? [helpers.createTextNode(token.summary)] : [],
                ),
                helpers.createNode("detailsContent", undefined, children.length ? children : [{ type: "paragraph" }]),
            ])
        },

        renderMarkdown: (node, helpers) => {
            const [summary, content] = node.content ?? []
            const body = helpers.renderChildren(content?.content ?? [], "\n\n").trim()
            const summaryText = escapeSummary((summary?.content ?? []).map((text) => text.text ?? "").join(""))
            return [
                "<details>",
                `<summary>${summaryText}</summary>`,
                "",
                ...(body ? [body, ""] : []),
                "</details>",
            ].join("\n")
        },
    }),
    DetailsSummary,
    DetailsContent,
]

export const codeBlock = CodeBlock.extend({
    addNodeView() {
        return ReactNodeViewRenderer(CodeBlockView, { update: renderOnAttrsChange })
    },
})

class FocusableTableView extends TableView {
    constructor(...args: ConstructorParameters<typeof TableView>) {
        super(...args)
        this.dom.tabIndex = 0
    }
}

export const table = [
    Table.configure({ View: FocusableTableView }).extend({
        renderMarkdown: (node, helpers) => renderTableToMarkdown(node, helpers).trim(),
    }),
    TableRow,
    TableHeader,
    TableCell,
]
