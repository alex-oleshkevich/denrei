import type { Editor } from "@tiptap/core"
import { lazy, type ReactNode, Suspense } from "react"
import type { EditorImplProps } from "./editor-impl"
import { RichTextView } from "./RichTextView"
import type { CollaborativeEditorProps, DocumentEditorProps } from "./types"

const EditorImpl = lazy(() => import("./editor-impl"))
const CollaborativeImpl = lazy(() => import("./collaborative-impl"))

export function lazyEditor(props: EditorImplProps, fallback: ReactNode) {
    return (
        <Suspense fallback={fallback}>
            <EditorImpl {...props} />
        </Suspense>
    )
}

function loading(props: DocumentEditorProps) {
    return (
        <div
            className={`min-w-0 ${props.handles === false ? "" : "pointer-coarse:pl-6"}`}
            style={{ minHeight: props.minHeight }}
        >
            <RichTextView
                markdown={props.value}
                renderReference={props.renderReference}
                resolveFile={props.resolveFile}
            />
        </div>
    )
}

export function DocumentEditor(props: DocumentEditorProps) {
    return lazyEditor(props, loading(props))
}

export function CollaborativeEditor(props: CollaborativeEditorProps) {
    return (
        <Suspense fallback={loading(props)}>
            <CollaborativeImpl key={props.collaboration.document.guid} {...props} />
        </Suspense>
    )
}

type EditorElement = HTMLElement & { editor?: Editor }

const editorIn = (container: HTMLElement) => container.querySelector<EditorElement>(".ProseMirror")?.editor

export const editorMarkdown = (container: HTMLElement) => editorIn(container)?.getMarkdown()

export function editorHasUnfinishedUploads(container: HTMLElement) {
    let hasUnfinishedUploads = false
    editorIn(container)?.state.doc.descendants((node) => {
        if (node.type.name === "media" && node.attrs.state !== "ready") hasUnfinishedUploads = true
        return !hasUnfinishedUploads
    })
    return hasUnfinishedUploads
}
