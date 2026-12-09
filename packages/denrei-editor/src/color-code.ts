import { Extension } from "@tiptap/core"
import { Plugin } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { COLOR_CODE_CLASS, COLOR_CODE_VAR, isColor } from "./color"

export const ColorCode = Extension.create({
    name: "colorCode",
    addProseMirrorPlugins() {
        return [
            new Plugin({
                state: {
                    init: (_, { doc }) => swatches(doc),
                    apply: (transaction, previous) => (transaction.docChanged ? swatches(transaction.doc) : previous),
                },
                props: {
                    decorations(state) {
                        return this.getState(state)
                    },
                },
            }),
        ]
    },
})

function swatches(doc: Parameters<typeof DecorationSet.create>[0]) {
    const decorations: Decoration[] = []
    doc.descendants((node, pos) => {
        if (node.isText && node.text && node.marks.some((mark) => mark.type.name === "code") && isColor(node.text)) {
            decorations.push(
                Decoration.inline(pos, pos + node.nodeSize, {
                    class: COLOR_CODE_CLASS,
                    style: `${COLOR_CODE_VAR}:${node.text.trim()}`,
                }),
            )
        }
    })
    return DecorationSet.create(doc, decorations)
}
