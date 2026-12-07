import type { ResolveFile } from "@denrei/editor"
import { AttachmentGallery } from "@denrei/kit/components/app/attachments"
import { useEffect, useState } from "react"
import type { CommentFile } from "./issue-feed-data"

export type CommentFilesProps = { files: readonly CommentFile[]; resolveFile?: ResolveFile }

export function CommentFiles({ files, resolveFile }: CommentFilesProps) {
    const [urls, setUrls] = useState<Record<string, string>>({})

    useEffect(() => {
        if (!resolveFile) return
        for (const { file_id } of files) {
            resolveFile(file_id).then(
                (resolved) => resolved && setUrls((current) => ({ ...current, [file_id]: resolved.url })),
                () => undefined,
            )
        }
    }, [files, resolveFile])

    if (files.length === 0) return null

    return (
        <AttachmentGallery
            attachments={files.map((file) => ({
                id: file.file_id,
                name: file.name,
                size: file.size,
                isImage: file.mime.startsWith("image/"),
                url: urls[file.file_id],
            }))}
        />
    )
}
