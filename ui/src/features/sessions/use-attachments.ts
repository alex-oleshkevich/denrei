import { useRef, useState } from "react"
import { useFileTransfer } from "@/lib/uploads"
import {
    type AttachmentRef,
    IMAGE_TYPES,
    MAX_ATTACHMENTS_PER_MESSAGE,
    MAX_IMAGE_BYTES,
    MAX_TEXT_FILE_BYTES,
    TEXT_FILE_EXTENSIONS,
} from "./sessions-data"

export type AttachmentKind = "image" | "text"

export const ATTACHMENT_ACCEPT = [...IMAGE_TYPES, "text/*", ...TEXT_FILE_EXTENSIONS.map((ext) => `.${ext}`)].join(",")

export type PromptAttachment = {
    key: string
    file: File | null
    name: string
    size_bytes: number
    kind: AttachmentKind
    status: "uploading" | "ready" | "failed"
    file_id: string | null
    problem: string | null
}

type LocalAttachment = PromptAttachment & { file: File }

const isImageType = (type: string) => (IMAGE_TYPES as readonly string[]).includes(type)
const isTextExtension = (extension: string) => (TEXT_FILE_EXTENSIONS as readonly string[]).includes(extension)

export function attachmentKind({ name, type }: { name: string; type: string }): AttachmentKind | null {
    if (isImageType(type)) return "image"
    if (type.startsWith("text/") || isTextExtension(name.split(".").pop()?.toLowerCase() ?? "")) return "text"
    return null
}

export function attachmentProblem(file: File, count: number): string | null {
    const kind = attachmentKind(file)
    if (count >= MAX_ATTACHMENTS_PER_MESSAGE) return "Too many files. Up to 10 per message."
    if (kind === null) return "Not supported. Only PNG, JPEG, GIF, WebP and text files."
    if (kind === "image" && file.size > MAX_IMAGE_BYTES) return "Too large. Images up to 5 MiB."
    if (kind === "text" && file.size > MAX_TEXT_FILE_BYTES) return "Too large. Text files up to 1 MiB."
    return null
}

export function useAttachments(workspace: string) {
    const { upload } = useFileTransfer(workspace)
    const [attachments, setAttachments] = useState<PromptAttachment[]>([])
    const latest = useRef<PromptAttachment[]>([])
    const stashed = useRef<PromptAttachment[]>(undefined)
    const lastKey = useRef(0)

    const commit = (change: (current: PromptAttachment[]) => PromptAttachment[]) => {
        latest.current = change(latest.current)
        setAttachments(latest.current)
    }

    const update = (key: string, changes: Partial<PromptAttachment>) => {
        const apply = (list: PromptAttachment[]) =>
            list.map((attachment) => (attachment.key === key ? { ...attachment, ...changes } : attachment))
        if (stashed.current) stashed.current = apply(stashed.current)
        commit(apply)
    }

    const send = async ({ key, file, kind }: LocalAttachment) => {
        try {
            const body = kind === "text" ? new File([file], file.name, { type: "text/plain" }) : file
            const { file_id } = await upload(body)
            update(key, { status: "ready", file_id })
        } catch {
            update(key, { status: "failed", problem: "Could not upload this file. Remove it and try again." })
        }
    }

    const add = (files: File[]) => {
        let count = latest.current.filter((attachment) => attachment.problem === null).length
        const added = files.map((file): LocalAttachment => {
            const problem = attachmentProblem(file, count)
            if (problem === null) count += 1
            return {
                key: String(++lastKey.current),
                file,
                name: file.name,
                size_bytes: file.size,
                kind: attachmentKind(file) ?? "text",
                status: problem === null ? "uploading" : "failed",
                file_id: null,
                problem,
            }
        })
        commit((current) => [...current, ...added])
        for (const attachment of added) if (attachment.status === "uploading") void send(attachment)
    }

    return {
        attachments,
        add,
        load: (refs: readonly AttachmentRef[]) =>
            commit(() =>
                refs.map(
                    ({ file_id, name, mime, size_bytes }): PromptAttachment => ({
                        key: String(++lastKey.current),
                        file: null,
                        name,
                        size_bytes,
                        kind: attachmentKind({ name, type: mime }) ?? "text",
                        status: "ready",
                        file_id,
                        problem: null,
                    }),
                ),
            ),
        stash: () => {
            stashed.current ??= latest.current
        },
        restore: () => {
            commit(() => stashed.current ?? [])
            stashed.current = undefined
        },
        remove: (key: string) => commit((current) => current.filter((attachment) => attachment.key !== key)),
        clear: () => commit(() => []),
        fileIds: attachments.flatMap((attachment) =>
            attachment.status === "ready" && attachment.file_id ? [attachment.file_id] : [],
        ),
        isUploading: attachments.some((attachment) => attachment.status === "uploading"),
        hasProblem: attachments.some((attachment) => attachment.problem !== null),
    }
}
