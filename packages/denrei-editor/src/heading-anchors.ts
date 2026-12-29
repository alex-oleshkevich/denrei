import { Extension } from "@tiptap/core"
import type { Node as ProseNode } from "@tiptap/pm/model"
import { type EditorState, Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"

type Anchors = { ids: Map<number, string>; decorations: DecorationSet }

const anchorsKey = new PluginKey<Anchors>("headingAnchors")

function slugify(text: string) {
    return text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, "-")
        .replace(/^-|-$/g, "")
}

export function uniqueSlugs(texts: readonly string[]) {
    const used = new Set<string>()
    return texts.map((text) => {
        const base = slugify(text) || "heading"
        let slug = base
        for (let copy = 2; used.has(slug); copy++) slug = `${base}-${copy}`
        used.add(slug)
        return slug
    })
}

function anchorsOf(doc: ProseNode): Anchors {
    const headings: { pos: number; node: ProseNode }[] = []
    doc.descendants((node, pos) => {
        if (node.type.name === "heading") headings.push({ pos, node })
        return !node.isTextblock
    })

    const slugs = uniqueSlugs(headings.map(({ node }) => node.textContent))
    const ids = new Map(headings.map(({ pos }, index) => [pos, slugs[index] as string]))
    const decorations = headings.map(({ pos, node }, index) =>
        Decoration.node(pos, pos + node.nodeSize, { id: slugs[index] as string }),
    )
    return { ids, decorations: DecorationSet.create(doc, decorations) }
}

export function headingAnchor(state: EditorState, pos: number) {
    return anchorsKey.getState(state)?.ids.get(pos)
}

export function scrollToHash(content: HTMLElement) {
    let id: string
    try {
        id = decodeURIComponent(location.hash.slice(1))
    } catch {
        return
    }
    if (id) content.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView()
}

export const headingAnchors = Extension.create({
    name: "headingAnchors",
    addProseMirrorPlugins() {
        return [
            new Plugin<Anchors>({
                key: anchorsKey,
                state: {
                    init: (_, { doc }) => anchorsOf(doc),
                    apply: (transaction, anchors) => (transaction.docChanged ? anchorsOf(transaction.doc) : anchors),
                },
                props: { decorations: (state) => anchorsKey.getState(state)?.decorations },
            }),
        ]
    },
})
