import type { Editor } from "@tiptap/core"
import type { Node } from "@tiptap/pm/model"
import { Plugin } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { type ReactNode, useEffect, useRef } from "react"
import { type RemotePerson, remoteCaret, remoteChange, remoteSelection } from "../remote-caret"

/** The caret sits right after the first `at` text; `selects` starts the selection at its first match. */
export type SampleCaret = {
    person: RemotePerson
    at: string
    selects?: string
    /** The selected text was just changed, so its tint fades. */
    isChange?: boolean
}

function findText(doc: Node, text: string): number | undefined {
    let found: number | undefined
    doc.descendants((node, pos) => {
        const index = found === undefined && node.isText ? (node.text?.indexOf(text) ?? -1) : -1
        if (index >= 0) found = pos + index
        return found === undefined
    })
    return found
}

function decorations(doc: Node, carets: readonly SampleCaret[], changedAt: number) {
    return DecorationSet.create(
        doc,
        carets.flatMap(({ person, at, selects, isChange }) => {
            const start = findText(doc, at)
            if (start === undefined) return []
            const head = start + at.length
            const from = selects === undefined ? undefined : findText(doc, selects)
            const caret = Decoration.widget(head, () => remoteCaret(person), { key: person.name, side: 1 })
            if (from === undefined) return [caret]
            const selection = isChange ? remoteChange(person, changedAt) : remoteSelection(person)
            return [Decoration.inline(from, head, selection), caret]
        }),
    )
}

type EditorElement = HTMLElement & { editor?: Editor }

export type RemoteCaretsProps = { carets: readonly SampleCaret[]; children: ReactNode }

/** Adds the carets to the editor inside, which has mounted by the time this effect runs. */
export function RemoteCarets({ carets, children }: RemoteCaretsProps) {
    const root = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const changedAt = performance.now()
        const plugin = new Plugin({ props: { decorations: (state) => decorations(state.doc, carets, changedAt) } })
        root.current?.querySelector<EditorElement>(".ProseMirror")?.editor?.registerPlugin(plugin)
    }, [carets])

    return (
        <div ref={root} className="contents">
            {children}
        </div>
    )
}
