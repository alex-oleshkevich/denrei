import { mergeAttributes, Node } from "@tiptap/core"
import { closeHistory } from "@tiptap/pm/history"
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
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
export const NEW_UNDO_STEP = "newUndoStep"
const freshKey = new PluginKey<DecorationSet>("embedFresh")

const newUndoStep = (tr: Transaction) => closeHistory(tr).setMeta(NEW_UNDO_STEP, true)

const isFresh = (decorations: readonly Decoration[]) => decorations.some((decoration) => decoration.spec.isFresh)

const renderOnAttrsChange: NonNullable<ReactNodeViewRendererOptions["update"]> = ({
    oldNode,
    newNode,
    oldDecorations,
    newDecorations,
    updateProps,
}) => {
    if (oldNode.type !== newNode.type) return false
    if (oldNode.attrs.url !== newNode.attrs.url || isFresh(oldDecorations) !== isFresh(newDecorations)) updateProps()
    return true
}

function EmbedView({ node, decorations, editor, getPos, deleteNode, updateAttributes }: NodeViewProps) {
    const { url } = node.attrs
    const keepLink = useCallback(() => {
        const from = getPos()
        if (from === undefined) return
        editor
            .chain()
            .command(({ tr }) => {
                newUndoStep(tr)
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
        <NodeViewWrapper data-slot="media-block">
            {url ? (
                <EmbedBlock
                    url={url}
                    isFresh={isFresh(decorations)}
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
                    init: () => DecorationSet.empty,
                    apply: (tr, fresh) => {
                        const pasted: number | undefined = tr.getMeta(PASTED)
                        if (pasted !== undefined)
                            return DecorationSet.create(tr.doc, [
                                Decoration.node(pasted, pasted + 1, {}, { isFresh: true }),
                            ])
                        // Other people's changes arrive outside the history and keep the person's own embed fresh.
                        if (tr.docChanged && tr.getMeta("addToHistory") !== false) return DecorationSet.empty
                        return fresh.map(tr.mapping, tr.doc)
                    },
                },
                props: {
                    decorations: (state) => freshKey.getState(state),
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

                        const tr = view.state.tr.replaceWith($from.before(), $from.after(), type.create({ url: text }))
                        view.dispatch(newUndoStep(tr.setMeta(PASTED, $from.before())).scrollIntoView())
                        return true
                    },
                },
            }),
        ]
    },

    markdownTokenizer: embedTokenizer,

    parseMarkdown: (token, helpers) => helpers.createNode("embed", { url: token.url }),

    renderMarkdown: (node) => String(node.attrs?.url ?? ""),
})
