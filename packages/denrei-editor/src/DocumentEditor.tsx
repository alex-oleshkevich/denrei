import { lazy, type ReactNode, Suspense } from "react"
import type { EditorImplProps } from "./editor-impl"
import { RichTextView } from "./RichTextView"
import type { DocumentEditorProps } from "./types"

const EditorImpl = lazy(() => import("./editor-impl"))

export function lazyEditor(props: EditorImplProps, fallback: ReactNode) {
    // The pickers are built per trigger when the editor mounts, so a new set of triggers remounts it.
    const triggers = props.references?.map((source) => source.trigger).join("\n")

    return (
        <Suspense fallback={fallback}>
            <EditorImpl key={triggers} {...props} />
        </Suspense>
    )
}

export function DocumentEditor(props: DocumentEditorProps) {
    return lazyEditor(
        props,
        <div
            className={`min-w-0 ${props.handles === false ? "" : "pointer-coarse:pl-6"}`}
            style={{ minHeight: props.minHeight }}
        >
            <RichTextView
                markdown={props.value}
                renderReference={props.renderReference}
                resolveFile={props.resolveFile}
            />
        </div>,
    )
}
