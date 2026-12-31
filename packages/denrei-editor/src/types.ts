import type { ReactNode } from "react"
import type { Awareness } from "y-protocols/awareness"
import type { Doc } from "yjs"
import type { RemotePerson } from "./remote-caret"

export type Reference = { kind: string; id: string }

export type ReferenceItem = Reference & { label: string; hint?: string; icon?: ReactNode; group?: string }

export type ReferenceSource = {
    trigger: string
    label: string
    empty: string
    allowSpaces?: boolean
    search: (query: string) => readonly ReferenceItem[] | Promise<readonly ReferenceItem[]>
    autolink?: { pattern: RegExp; accept: (text: string) => Reference | undefined }
}

export type ResolvedFile = { url: string; mime: string; name: string; size: number }

export type UploadFile = (file: File) => Promise<{ file_id: string }>

export type ResolveFile = (file_id: string) => Promise<ResolvedFile | undefined>

export type RenderReference = (reference: Reference) => ReactNode

export type DocumentEditorProps = {
    value: string
    /** `base` is the text that the change was made to, which can be older than `value`. */
    onCommit?: (markdown: string, base: string) => void
    references?: readonly ReferenceSource[]
    renderReference?: RenderReference
    upload?: UploadFile
    resolveFile?: ResolveFile
    editable?: boolean
    handles?: boolean
    placeholder?: string
    minHeight?: string
    "aria-label": string
}

export type CommentEditorProps = {
    value: string
    onChange: (markdown: string) => void
    onSubmit: (markdown: string) => void
    references?: readonly ReferenceSource[]
    renderReference?: RenderReference
    placeholder?: string
    autoFocus?: boolean
    editable?: boolean
    "aria-label": string
}

export type Collaboration = {
    document: Doc
    awareness: Awareness
    personOf: (clientId: number) => RemotePerson
}

export type CollaborativeEditorProps = Omit<DocumentEditorProps, "onCommit"> & { collaboration: Collaboration }
