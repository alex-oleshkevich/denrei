import { type Editor, InputRule, mergeAttributes, Node } from "@tiptap/core"
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react"
import { createContext, type RefObject, use } from "react"
import { referenceElement } from "./ReferenceChip"
import { type SuggestionItem, suggestion } from "./suggestions"
import { REFERENCE_TOKEN, referenceTokenizer } from "./syntax"
import type { Reference, ReferenceItem, ReferenceSource, RenderReference } from "./types"

const AUTOLINK_END = /^[\s.,;:!?)]$/

export const ReferenceContext = createContext<RenderReference | undefined>(undefined)

function ReferenceView({ node }: NodeViewProps) {
    const renderReference = use(ReferenceContext)
    const reference = node.attrs as Reference
    return <NodeViewWrapper as="span">{referenceElement(reference, renderReference)}</NodeViewWrapper>
}

function referenceContent(reference: Reference, after: string) {
    return [
        { type: "reference", attrs: reference },
        { type: "text", text: after },
    ]
}

function suggestionItem({ kind, id, label, hint, icon, group = "" }: ReferenceItem): SuggestionItem {
    return {
        id: `${kind}:${id}`,
        label,
        hint,
        icon,
        group,
        run: (editor, range) =>
            editor.chain().focus().insertContentAt(range, referenceContent({ kind, id }, " ")).run(),
    }
}

export function referencePicker(
    editor: Editor,
    { trigger, allowSpaces, label, empty }: ReferenceSource,
    sources: RefObject<readonly ReferenceSource[]>,
) {
    const source = () => sources.current.find((candidate) => candidate.trigger === trigger)
    return suggestion(editor, `reference-${trigger}`, {
        char: trigger,
        allowSpaces,
        label,
        empty,
        items: async (query) => ((await source()?.search(query)) ?? []).map(suggestionItem),
    })
}

export function referenceNode(sources: RefObject<readonly ReferenceSource[]>) {
    return Node.create({
        name: "reference",
        group: "inline",
        inline: true,
        atom: true,
        selectable: true,

        addAttributes() {
            return { kind: { default: "" }, id: { default: "" } }
        },

        parseHTML() {
            return [
                {
                    tag: "span[data-reference]",
                    getAttrs: (element) => {
                        const token = `[[${element.getAttribute("data-kind")}:${element.getAttribute("data-id")}]]`
                        const match = REFERENCE_TOKEN.exec(token)
                        return match?.[0] === token && { kind: match[1], id: match[2] }
                    },
                },
            ]
        },

        renderHTML({ node, HTMLAttributes }) {
            return [
                "span",
                mergeAttributes(HTMLAttributes, {
                    "data-reference": "",
                    "data-kind": node.attrs.kind,
                    "data-id": node.attrs.id,
                }),
            ]
        },

        addNodeView() {
            return ReactNodeViewRenderer(ReferenceView)
        },

        markdownTokenizer: referenceTokenizer,

        parseMarkdown: (token, helpers) => helpers.createNode("reference", { kind: token.kind, id: token.id }),

        renderMarkdown: (node) => `[[${node.attrs?.kind}:${node.attrs?.id}]]`,

        addProseMirrorPlugins() {
            return sources.current.map((source) => referencePicker(this.editor, source, sources))
        },

        addInputRules() {
            return [
                new InputRule({
                    find: (text) => {
                        const after = text.slice(-1)
                        if (!AUTOLINK_END.test(after)) return null

                        const before = text.slice(0, -1)
                        for (const { autolink } of sources.current) {
                            if (!autolink) continue
                            autolink.pattern.lastIndex = 0
                            const key = autolink.pattern.exec(before)
                            if (!key || key.index + key[0].length !== before.length) continue

                            const reference = autolink.accept(key[0])
                            if (reference) return { index: key.index, text: key[0] + after, data: { reference, after } }
                        }
                        return null
                    },
                    handler: ({ range, match, chain }) => {
                        const { reference, after } = match.data as { reference: Reference; after: string }
                        chain().insertContentAt(range, referenceContent(reference, after)).run()
                    },
                }),
            ]
        },
    })
}
