import { Extension } from "@tiptap/core"
import { Collaboration as CollaborationExtension } from "@tiptap/extension-collaboration"
import { Plugin } from "@tiptap/pm/state"
import { yCursorPlugin, ySyncPluginKey, yUndoPluginKey } from "@tiptap/y-tiptap"
import { type RefObject, useRef, useState } from "react"
import { type Doc, type Transaction, XmlElement, XmlFragment, XmlText } from "yjs"
import { type TrackBlock, trackByDom } from "./block-handle"
import EditorImpl, { type SharedEditing } from "./editor-impl"
import { NEW_UNDO_STEP } from "./embed-node"
import { remoteCaret, remoteChange, remoteSelection, resumeFades } from "./remote-caret"
import type { Collaboration, CollaborativeEditorProps } from "./types"

type AwarenessChange = { added: number[]; updated: number[]; removed: number[] }
// Set by the server on the entries that show what an agent changed.
type AgentChange = { has_caret: boolean }

const SHARED_FIELD = "default"
const LABEL_REFRESH_MS = 1000
// As much room around the caret as ProseMirror's own scrolling leaves.
const CARET_GAP_PX = 5

// The cursor plugin keeps a caret's element while its person moves, so a fresh label restarts its fade.
// A copy costs less than restarting the animation, which recalculates every style.
function remoteCursors(collaboration: RefObject<Collaboration>) {
    const { awareness } = collaboration.current
    const personOf = (clientId: number) => collaboration.current.personOf(clientId)
    const changeOf = (clientId: number): AgentChange | undefined => awareness.getStates().get(clientId)?.change
    const carets = new Map<number, HTMLElement>()
    const shownAt = new Map<number, number>()
    const changedAt = new Map<number, number>()
    const firstSeen = (clientId: number) => {
        const at = changedAt.get(clientId) ?? performance.now()
        changedAt.set(clientId, at)
        return at
    }
    const showLabels = ({ added, updated, removed }: AwarenessChange) => {
        for (const clientId of removed) {
            carets.delete(clientId)
            shownAt.delete(clientId)
            changedAt.delete(clientId)
        }
        const now = performance.now()
        for (const clientId of [...added, ...updated]) {
            const label = carets.get(clientId)?.firstElementChild
            if (!label || now - (shownAt.get(clientId) ?? 0) < LABEL_REFRESH_MS) continue
            shownAt.set(clientId, now)
            label.replaceWith(label.cloneNode(true))
        }
    }

    return Extension.create({
        name: "remoteCursors",
        onCreate: () => awareness.on("change", showLabels),
        onDestroy: () => awareness.off("change", showLabels),
        addProseMirrorPlugins: () => [
            yCursorPlugin(awareness, {
                cursorBuilder: (_, clientId) => {
                    // An agent's edit of several places shows its name at one of them.
                    if (changeOf(clientId)?.has_caret === false) return document.createElement("span")
                    const caret = remoteCaret(personOf(clientId))
                    carets.set(clientId, caret)
                    return caret
                },
                selectionBuilder: (_, clientId) =>
                    changeOf(clientId)
                        ? remoteChange(personOf(clientId), firstSeen(clientId))
                        : remoteSelection(personOf(clientId)),
            }),
            new Plugin({ view: () => ({ update: (view) => resumeFades(view.dom) }) }),
        ],
    })
}

// Two people who start typing in the same empty block must write into one text: each would otherwise add its own,
// and the two would merge letter by letter. The text joins the block in the change that made it.
function emptyTexts(document: Doc) {
    let isTextblock = (_name: string) => false
    const giveTexts = (transaction: Transaction) => {
        if (!transaction.local) return
        const isNew = (type: XmlElement) =>
            type._item !== null && type._item.id.clock >= (transaction.beforeState.get(type._item.id.client) ?? 0)
        const empty = new Set<XmlElement>()
        const collect = (type: unknown) => {
            if (type instanceof XmlElement && isTextblock(type.nodeName)) {
                if (type.length === 0) empty.add(type)
                return
            }
            if (!(type instanceof XmlElement || type instanceof XmlFragment)) return
            for (const child of type.toArray())
                if (child instanceof XmlElement && (isTextblock(child.nodeName) || isNew(child))) collect(child)
        }
        for (const type of transaction.changed.keys()) collect(type)
        if (empty.size === 0) return
        document.transact(() => {
            for (const block of empty) block.insert(0, [new XmlText()])
        }, transaction.origin)
    }

    return Extension.create({
        name: "emptyTexts",
        onCreate() {
            const { nodes } = this.editor.schema
            isTextblock = (name) => nodes[name]?.isTextblock === true
            document.on("beforeObserverCalls", giveTexts)
        },
        onDestroy: () => document.off("beforeObserverCalls", giveTexts),
    })
}

const SharedDocument = Extension.create({
    name: "sharedDocument",
    addProseMirrorPlugins: () => [
        new Plugin({
            filterTransaction: (tr, state) => {
                if (tr.getMeta(NEW_UNDO_STEP)) yUndoPluginKey.getState(state)?.undoManager.stopCapturing()
                return true
            },
            // One's own undo or redo shows what it changed. A native scroll keeps the caret clear of the sticky notice.
            view: () => ({
                update: (view, previous) => {
                    if (!ySyncPluginKey.getState(view.state)?.isUndoRedoOperation || view.state.doc === previous.doc)
                        return
                    // A mark at the caret, outside the editor's own DOM: its block may be taller than the screen.
                    const { head } = view.state.selection
                    const { node } = view.domAtPos(head)
                    const at = node instanceof Element ? node : node.parentElement
                    const caret = view.coordsAtPos(head)
                    const mark = document.createElement("span")
                    mark.style.cssText = `position:absolute;width:1px;height:${caret.bottom - caret.top + 2 * CARET_GAP_PX}px`
                    if (at) mark.style.scrollMargin = getComputedStyle(at).scrollMargin
                    view.dom.after(mark)
                    mark.style.top = `${caret.top - CARET_GAP_PX - (mark.offsetParent ?? document.body).getBoundingClientRect().top}px`
                    mark.scrollIntoView({ block: "nearest" })
                    mark.remove()
                },
            }),
            props: {
                // Another person's change keeps the caret where it is, so scrolling to it would only force a layout.
                handleScrollToSelection: (view) => {
                    const sync = ySyncPluginKey.getState(view.state)
                    return Boolean(sync?.isChangeOrigin && !sync.isUndoRedoOperation)
                },
            },
        }),
    ],
})

// The binding replaces the whole document for each change from another person, so a mapped position would be lost.
// The shared element of the block keeps its identity; once someone deletes it, it leaves the fragment.
const trackSharedBlock: TrackBlock = (editor, start) => {
    const sync = ySyncPluginKey.getState(editor.state)
    if (!sync) return trackByDom(editor, start)
    const fragment = sync.binding.type
    const element = fragment.get(editor.state.doc.resolve(start).index(0))
    return () => {
        const index = fragment.toArray().indexOf(element)
        if (index < 0) return null
        let pos = 0
        for (let i = 0; i < index; i++) pos += editor.state.doc.child(i).nodeSize
        return pos
    }
}

export default function CollaborativeImpl({ collaboration, ...props }: CollaborativeEditorProps) {
    const latest = useRef(collaboration)
    latest.current = collaboration
    const [shared] = useState<SharedEditing>(() => ({
        extensions: [
            CollaborationExtension.configure({ document: collaboration.document, field: SHARED_FIELD }),
            remoteCursors(latest),
            emptyTexts(collaboration.document),
            SharedDocument,
        ],
        // Disabling keeps the binding from deleting what the editor cannot show; the page reports the stop.
        onContentError: ({ editor, disableCollaboration }) => {
            disableCollaboration()
            editor.setEditable(false)
        },
        trackBlock: trackSharedBlock,
    }))

    return <EditorImpl {...props} value="" shared={shared} />
}
