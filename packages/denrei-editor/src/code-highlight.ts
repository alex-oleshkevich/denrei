import { Extension } from "@tiptap/core"
import type { Node } from "@tiptap/pm/model"
import { Plugin } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"
import { colorRanges, ready } from "./highlight"

const REHIGHLIGHT_DELAY_MS = 120
const HIGHLIGHT_PREFIX = "code-"
const MOUNT_RETRIES = 10
const LIVE_RANGE_LIMIT = 200

type Painted = { key: string; text: globalThis.Node | null; ranges: StaticRange[] }

const highlights = new Map<string, Highlight>()
let sheet: HTMLStyleElement | undefined

function highlightFor(light: string, dark: string) {
    const name = `${HIGHLIGHT_PREFIX}${light}-${dark}`.replace(/[^\w-]/g, "")
    let highlight = highlights.get(name)
    if (!highlight) {
        highlight = new Highlight()
        highlights.set(name, highlight)
        CSS.highlights.set(name, highlight)
        sheet ??= document.head.appendChild(document.createElement("style"))
        sheet.append(`::highlight(${name}){color:${light}}.dark ::highlight(${name}){color:${dark}}`)
    }
    return highlight
}

const blockKey = (node: Node) => `${node.attrs.language}\n${node.textContent}`

function unpaint(painted: Painted) {
    for (const range of painted.ranges) for (const highlight of highlights.values()) highlight.delete(range)
}

const textOf = (code: HTMLElement) => document.createTreeWalker(code, NodeFilter.SHOW_TEXT).nextNode()

function paint(code: HTMLElement, node: Node) {
    const text = textOf(code)
    const ranges: StaticRange[] = []
    if (text instanceof Text && text.length === node.textContent.length) {
        for (const { from, to, light, dark } of colorRanges(node.textContent, node.attrs.language ?? "")) {
            const range = new StaticRange({
                startContainer: text,
                startOffset: from,
                endContainer: text,
                endOffset: to,
            })
            highlightFor(light, dark).add(range)
            ranges.push(range)
        }
    }
    return { key: blockKey(node), text, ranges }
}

async function refresh(view: EditorView, painted: Map<Element, Painted>, retry: () => void) {
    const blocks: { node: Node; code: HTMLElement }[] = []
    let isMounting = false
    view.state.doc.descendants((node, pos) => {
        if (node.type.name !== "codeBlock") return !node.isTextblock
        const dom = view.nodeDOM(pos)
        const code = dom instanceof HTMLElement ? dom.querySelector("code") : undefined
        if (code) blocks.push({ node, code })
        else isMounting = true
        return false
    })
    if (isMounting) retry()

    await Promise.all(blocks.map(({ node }) => ready(node.attrs.language)))
    if (view.isDestroyed) return

    for (const [code, entry] of painted) {
        if (blocks.some((block) => block.code === code)) continue
        unpaint(entry)
        painted.delete(code)
    }
    for (const { node, code } of blocks) {
        const entry = painted.get(code)
        if (entry?.key === blockKey(node) && entry.text === textOf(code)) continue
        if (entry) unpaint(entry)
        painted.set(code, paint(code, node))
    }
}

export const CodeHighlight = Extension.create({
    name: "codeHighlight",
    addProseMirrorPlugins() {
        return [
            new Plugin({
                view(view) {
                    const painted = new Map<Element, Painted>()
                    let timer: number | undefined
                    let retries = 0
                    const schedule = (delay: number) => {
                        window.clearTimeout(timer)
                        timer = window.setTimeout(() => refresh(view, painted, retry), delay)
                    }
                    const retry = () => {
                        if (retries++ < MOUNT_RETRIES) schedule(REHIGHLIGHT_DELAY_MS)
                    }
                    if (CSS.highlights) schedule(0)
                    return {
                        update: (updated, previous) => {
                            if (!CSS.highlights || updated.state.doc === previous.doc) return
                            const { $from } = updated.state.selection
                            const dom = $from.parent.type.name === "codeBlock" ? updated.nodeDOM($from.before()) : null
                            const code = dom instanceof HTMLElement ? dom.querySelector("code") : null
                            const entry = code && painted.get(code)
                            if (entry && entry.ranges.length > LIVE_RANGE_LIMIT) {
                                unpaint(entry)
                                entry.ranges = []
                            }
                            retries = 0
                            schedule(REHIGHLIGHT_DELAY_MS)
                        },
                        destroy: () => {
                            window.clearTimeout(timer)
                            for (const entry of painted.values()) unpaint(entry)
                        },
                    }
                },
            }),
        ]
    },
})
