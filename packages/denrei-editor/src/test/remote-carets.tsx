import type { Editor } from "@tiptap/core"
import type { Node } from "@tiptap/pm/model"
import { Plugin } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { type ReactNode, useEffect, useRef } from "react"
import { type RemotePerson, remoteCaret, remoteSelection } from "../remote-caret"

/** The caret sits right after the first `at` text; `selects` starts the selection at its first match. */
export type SampleCaret = { person: RemotePerson; at: string; selects?: string }

function findText(doc: Node, text: string): number | undefined {
    let found: number | undefined
    doc.descendants((node, pos) => {
        const index = found === undefined && node.isText ? (node.text?.indexOf(text) ?? -1) : -1
        if (index >= 0) found = pos + index
        return found === undefined
    })
    return found
}

function decorations(doc: Node, carets: readonly SampleCaret[]) {
    return DecorationSet.create(
        doc,
        carets.flatMap(({ person, at, selects }) => {
            const start = findText(doc, at)
            if (start === undefined) return []
            const head = start + at.length
            const from = selects === undefined ? undefined : findText(doc, selects)
            const caret = Decoration.widget(head, () => remoteCaret(person), { key: person.name, side: 1 })
            return from === undefined ? [caret] : [Decoration.inline(from, head, remoteSelection(person)), caret]
        }),
    )
}

type EditorElement = HTMLElement & { editor?: Editor }

export type RemoteCaretsProps = { carets: readonly SampleCaret[]; children: ReactNode }

/** Adds the carets to the editor inside, once its lazy chunk has mounted. */
export function RemoteCarets({ carets, children }: RemoteCaretsProps) {
    const root = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const plugin = new Plugin({ props: { decorations: (state) => decorations(state.doc, carets) } })
        const attach = () => {
            const editor = root.current?.querySelector<EditorElement>(".ProseMirror")?.editor
            if (!editor) return false
            editor.registerPlugin(plugin)
            return true
        }
        if (attach() || !root.current) return
        const observer = new MutationObserver(() => attach() && observer.disconnect())
        observer.observe(root.current, { childList: true, subtree: true })
        return () => observer.disconnect()
    }, [carets])

    return (
        <div ref={root} className="contents">
            {children}
        </div>
    )
}
