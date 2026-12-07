import { mergeAttributes, Node } from "@tiptap/core"
import { closeHistory, isHistoryTransaction } from "@tiptap/pm/history"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import {
    type NodeViewProps,
    NodeViewWrapper,
    ReactNodeViewRenderer,
    type ReactNodeViewRendererOptions,
} from "@tiptap/react"
import { useCallback } from "react"
import { EmbedBlock } from "./EmbedBlock"
import { EmbedInput } from "./EmbedInput"
import { parseEmbed } from "./embed"
import { embedTokenizer } from "./syntax"

const PASTED = "embedPasted"
const CLEARED = "embedCleared"
const freshKey = new PluginKey<boolean>("embedFresh")

const renderOnAttrsChange: NonNullable<ReactNodeViewRendererOptions["update"]> = ({
    oldNode,
    newNode,
    updateProps,
}) => {
    if (oldNode.type !== newNode.type) return false
    if (oldNode.attrs.url !== newNode.attrs.url || oldNode.attrs.isFresh !== newNode.attrs.isFresh) updateProps()
    return true
}

function EmbedView({ node, editor, getPos, deleteNode, updateAttributes }: NodeViewProps) {
    const { url, isFresh } = node.attrs
    const keepLink = useCallback(() => {
        const from = getPos()
        if (from === undefined) return
        editor
            .chain()
            .command(({ tr }) => {
                closeHistory(tr)
                return true
            })
            .insertContentAt(
                { from, to: from + 1 },
                {
                    type: "paragraph",
                    content: [{ type: "text", text: url, marks: [{ type: "link", attrs: { href: url } }] }],
                },
            )
            .run()
    }, [editor, getPos, url])
    const submit = useCallback((next: string) => updateAttributes({ url: next }), [updateAttributes])

    return (
        <NodeViewWrapper data-slot="media-block" className="my-2">
            {url ? (
                <EmbedBlock
                    url={url}
                    isFresh={isFresh}
                    onKeepLink={keepLink}
                    onRemove={editor.isEditable ? deleteNode : undefined}
                />
            ) : (
                <EmbedInput onSubmit={submit} onCancel={deleteNode} />
            )}
        </NodeViewWrapper>
    )
}

export const embed = Node.create({
    name: "embed",
    group: "block",
    atom: true,
    selectable: true,
    draggable: true,

    addAttributes() {
        return {
            url: { default: "", rendered: false },
            isFresh: { default: false, rendered: false },
        }
    },

    parseHTML() {
        return [
            {
                tag: "div[data-embed]",
                getAttrs: (element) => {
                    const url = element.getAttribute("data-embed") ?? ""
                    return parseEmbed(url) ? { url } : false
                },
            },
        ]
    },

    renderHTML({ node, HTMLAttributes }) {
        return ["div", mergeAttributes(HTMLAttributes, { "data-embed": node.attrs.url })]
    },

    addNodeView() {
        return ReactNodeViewRenderer(EmbedView, { update: renderOnAttrsChange })
    },

    addProseMirrorPlugins() {
        const type = this.type

        return [
            new Plugin({
                key: freshKey,
                state: {
                    init: () => false,
                    apply: (tr, hasFresh) =>
                        tr.getMeta(PASTED) || isHistoryTransaction(tr) ? true : tr.getMeta(CLEARED) ? false : hasFresh,
                },
                props: {
                    handlePaste: (view, event) => {
                        const text = event.clipboardData?.getData("text/plain").trim() ?? ""
                        const { selection } = view.state
                        const { $from } = selection
                        const parent = $from.node($from.depth - 1)
                        const index = $from.index($from.depth - 1)
                        if (
                            !selection.empty ||
                            $from.parent.type.name !== "paragraph" ||
                            $from.parent.content.size ||
                            !parseEmbed(text) ||
                            !parent.canReplaceWith(index, index + 1, type)
                        )
                            return false

                        const block = type.create({ url: text, isFresh: true })
                        const tr = view.state.tr.replaceWith($from.before(), $from.after(), block)
                        view.dispatch(closeHistory(tr.setMeta(PASTED, true)).scrollIntoView())
                        return true
                    },
                },
                appendTransaction: (transactions, _before, state) => {
                    if (
                        !freshKey.getState(state) ||
                        !transactions.some((tr) => tr.docChanged) ||
                        transactions.some((tr) => tr.getMeta(PASTED))
                    )
                        return null
                    let cleared = state.tr.setMeta("addToHistory", false).setMeta(CLEARED, true)
                    state.doc.descendants((node, pos) => {
                        if (node.type === type && node.attrs.isFresh)
                            cleared = cleared.setNodeMarkup(pos, undefined, { ...node.attrs, isFresh: false })
                    })
                    return cleared
                },
            }),
        ]
    },

    markdownTokenizer: embedTokenizer,

    parseMarkdown: (token, helpers) => helpers.createNode("embed", { url: token.url }),

    renderMarkdown: (node) => String(node.attrs?.url ?? ""),
})
