import type { Editor, JSONContent } from "@tiptap/core"
import type { EditorProps } from "@tiptap/pm/view"
import { EditorContent, useEditor } from "@tiptap/react"
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react"
import BlockHandle from "./block-handle"
import { documentExtensions } from "./extensions"
import { headingAnchors, scrollToHash } from "./heading-anchors"
import { MediaContext } from "./media-node"
import { ReferenceContext } from "./reference-node"
import { isPickerOpen } from "./suggestions"
import { isTooNested } from "./syntax"
import type { DocumentEditorProps } from "./types"

const COMMIT_DELAY_MS = 1000

export type EditorImplProps = DocumentEditorProps & {
    variant?: "doc" | "compact"
    autoFocus?: boolean
    onSubmit?: (markdown: string) => void
    onEscape?: () => void
}

function plainText(text: string): JSONContent {
    return { type: "doc", content: [{ type: "paragraph", content: text ? [{ type: "text", text }] : [] }] }
}

function parseMarkdown(editor: Editor, markdown: string): JSONContent | undefined {
    if (isTooNested(markdown)) return undefined
    try {
        const doc = editor.markdown?.parse(markdown)
        return doc?.content?.length ? doc : plainText("")
    } catch {
        // marked recurses once per nesting level, so a depth the check lets through can still throw RangeError.
        return undefined
    }
}

// A body that cannot be parsed safely opens read-only as plain text, so it is never serialized back.
function load(editor: Editor, markdown: string, isFallback: RefObject<boolean>) {
    const doc = parseMarkdown(editor, markdown)
    isFallback.current = !doc
    return doc ?? plainText(markdown)
}

export default function EditorImpl({
    value,
    onCommit,
    onSubmit,
    onEscape,
    references = [],
    renderReference,
    upload,
    resolveFile,
    editable = true,
    handles = true,
    placeholder = "",
    minHeight,
    autoFocus = false,
    variant = "doc",
    "aria-label": ariaLabel,
}: EditorImplProps) {
    const onCommitRef = useRef(onCommit)
    const onSubmitRef = useRef(onSubmit)
    const onEscapeRef = useRef(onEscape)
    const referencesRef = useRef(references)
    const filesRef = useRef({ upload, resolveFile })
    const isEditable = useRef(editable)
    const isFallback = useRef(false)
    const isDirty = useRef(false)
    const commitTimer = useRef<number | undefined>(undefined)
    const lastCommitted = useRef(value)
    const wrapper = useRef<HTMLDivElement>(null)
    const [extensions] = useState(() => [
        ...documentExtensions(placeholder, referencesRef, filesRef),
        ...(variant === "doc" ? [headingAnchors] : []),
    ])

    const [editorProps] = useState<EditorProps>(() => ({
        attributes: () => ({
            "aria-multiline": "true",
            "aria-readonly": String(!isEditable.current || isFallback.current),
            "aria-label": ariaLabel,
        }),
        handlePaste: (view, event) => {
            commit()
            const text = event.clipboardData?.getData("text/plain") ?? ""
            if (!isTooNested(text)) return false
            view.dispatch(view.state.tr.insertText(text))
            return true
        },
        handleDrop: () => {
            commit()
            return false
        },
        handleKeyDown: (view, event) => {
            if (event.key === "Escape" && !isPickerOpen(view.state)) onEscapeRef.current?.()
            const isSend = event.key === "Enter" && !event.shiftKey && !event.isComposing
            // Touch keyboards have no Shift+Enter, so Enter adds a line there and the host's Send button sends.
            const isTouch = window.matchMedia("(pointer: coarse)").matches
            if (!onSubmitRef.current || !isSend || isTouch || isPickerOpen(view.state)) return false
            event.stopPropagation()
            isDirty.current = false
            onSubmitRef.current(editor.getMarkdown())
            return true
        },
    }))

    function emit() {
        lastCommitted.current = editor.getMarkdown()
        onCommitRef.current?.(lastCommitted.current)
    }

    function commit() {
        window.clearTimeout(commitTimer.current)
        if (!isDirty.current) return
        isDirty.current = false
        if (variant === "doc") emit()
    }

    const editor = useEditor({
        extensions,
        editorProps,
        autofocus: autoFocus ? "end" : false,
        onBeforeCreate: ({ editor: created }) => {
            created.options.content = load(created, value, isFallback)
            created.options.editable = editable && !isFallback.current
        },
        onCreate: () => variant === "doc" && scrollToHash(),
        shouldRerenderOnTransaction: false,
        onUpdate: () => {
            isDirty.current = true
            window.clearTimeout(commitTimer.current)
            if (variant === "compact") emit()
            else commitTimer.current = window.setTimeout(commit, COMMIT_DELAY_MS)
        },
        onBlur: commit,
    })

    useLayoutEffect(() => {
        onCommitRef.current = onCommit
        onSubmitRef.current = onSubmit
        onEscapeRef.current = onEscape
        referencesRef.current = references
        filesRef.current = { upload, resolveFile }
        isEditable.current = editable
    })

    // biome-ignore lint/correctness/useExhaustiveDependencies: flush pending edits once, on unmount
    useEffect(() => commit, [])

    useEffect(() => {
        // The server trims what it stores, and that must not reset the text or the cursor.
        const isNewText = value.trim() !== lastCommitted.current.trim()
        if (isNewText && !(editor.isFocused && isDirty.current)) {
            lastCommitted.current = value
            editor.commands.setContent(load(editor, value, isFallback), { emitUpdate: false })
        }
        const isWritable = editable && !isFallback.current
        if (editor.isEditable !== isWritable) editor.setEditable(isWritable, false)
    }, [editor, editable, value])

    const showsHandle = handles && variant === "doc"

    return (
        // biome-ignore lint/a11y/noStaticElementInteractions: the blank area below the text focuses the editor for pointer users; the editor itself is the keyboard target
        <div
            ref={wrapper}
            data-slot="rich-editor"
            data-variant={variant}
            className={`group/editor relative min-w-0 flex-1 ${showsHandle ? "pointer-coarse:pl-6" : ""}`}
            style={{ minHeight }}
            onMouseDown={(event) => {
                if (event.target !== event.currentTarget || !editor.isEditable) return
                event.preventDefault()
                editor.commands.focus("end")
            }}
        >
            <ReferenceContext value={renderReference}>
                <MediaContext value={resolveFile}>
                    <EditorContent editor={editor} />
                </MediaContext>
            </ReferenceContext>
            {showsHandle && <BlockHandle editor={editor} container={wrapper} commit={commit} />}
        </div>
    )
}
