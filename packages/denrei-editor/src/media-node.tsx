import { type Editor, Node } from "@tiptap/core"
import { FileHandler } from "@tiptap/extension-file-handler"
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react"
import { createContext, type RefObject, use } from "react"
import { MediaBlock, type MediaState } from "./MediaBlock"
import { mediaTokenizer } from "./syntax"
import type { ResolveFile, UploadFile } from "./types"
import { uploadsInThisTab } from "./uploads"

export type MediaFiles = { upload?: UploadFile; resolveFile?: ResolveFile }

export const MediaContext = createContext<ResolveFile | undefined>(undefined)

const UNSAFE_NAME = /[\][\r\n]/g

const isElsewhere = (attrs: Record<string, unknown>) =>
    attrs.state !== "ready" && !uploadsInThisTab.has(String(attrs.file_id))

function MediaView({ node, editor, deleteNode }: NodeViewProps) {
    const resolveFile = use(MediaContext)
    const { file_id, name, state } = node.attrs

    return (
        <NodeViewWrapper data-slot="media-block">
            <MediaBlock
                fileId={file_id}
                name={name}
                state={state}
                resolveFile={resolveFile}
                onRemove={editor.isEditable ? deleteNode : undefined}
            />
        </NodeViewWrapper>
    )
}

function setState(editor: Editor, key: string, attrs: { file_id?: string; state: MediaState }) {
    if (editor.isDestroyed) return false
    let isFound = false
    editor.state.doc.descendants((node, pos) => {
        if (node.type.name !== "media" || node.attrs.file_id !== key) return true
        // The upload ending is no step of the person's: undo must not take the file back to "Uploading…".
        const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs })
        editor.view.dispatch(tr.setMeta("addToHistory", false))
        isFound = true
        return false
    })
    return isFound
}

export function uploadFiles(editor: Editor, files: readonly File[], upload: UploadFile, position?: number) {
    const pending = files.map((file) => ({
        file,
        key: `upload-${crypto.randomUUID()}`,
        name: file.name.replace(UNSAFE_NAME, ""),
    }))
    for (const { key } of pending) uploadsInThisTab.add(key)
    const content = pending.map(({ key, name }) => ({
        type: "media",
        attrs: { file_id: key, name, state: "pending" },
    }))
    editor
        .chain()
        .focus()
        .insertContentAt(position ?? editor.state.selection.to, content)
        .run()

    for (const { file, key } of pending) {
        upload(file).then(
            ({ file_id }) => {
                setState(editor, key, { file_id, state: "ready" })
                uploadsInThisTab.delete(key)
            },
            () => {
                if (!setState(editor, key, { state: "error" })) uploadsInThisTab.delete(key)
            },
        )
    }
}

export function mediaExtensions(files: RefObject<MediaFiles>) {
    const media = Node.create({
        name: "media",
        group: "block",
        atom: true,
        selectable: true,
        draggable: true,

        addAttributes() {
            return { file_id: { default: "" }, name: { default: "" }, state: { default: "ready" } }
        },

        parseHTML() {
            return [{ tag: "div[data-media]" }]
        },

        renderHTML({ node }) {
            return ["div", { "data-media": "", "data-file-id": node.attrs.file_id }, node.attrs.name]
        },

        addNodeView() {
            return ReactNodeViewRenderer(MediaView, {
                attrs: ({ node }) => ({ "data-elsewhere": String(isElsewhere(node.attrs)) }),
            })
        },

        markdownTokenizer: mediaTokenizer,

        parseMarkdown: (token, helpers) =>
            helpers.createNode("media", { file_id: token.fileId, name: token.name, state: "ready" }),

        renderMarkdown: (node) =>
            node.attrs?.state === "ready" ? `![${node.attrs.name}](file:${node.attrs.file_id})` : "",
    })

    if (!files.current.upload) return [media]

    const handle = (editor: Editor, dropped: File[], position?: number) =>
        files.current.upload && uploadFiles(editor, dropped, files.current.upload, position)

    return [
        media,
        FileHandler.configure({
            consumePasteEvent: true,
            onPaste: (editor, pasted) => handle(editor, pasted),
            onDrop: handle,
        }),
    ]
}
