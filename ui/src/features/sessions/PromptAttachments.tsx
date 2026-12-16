import {
    Attachment,
    AttachmentAction,
    AttachmentActions,
    AttachmentContent,
    AttachmentDescription,
    AttachmentGroup,
    AttachmentMedia,
    AttachmentTitle,
} from "@denrei/kit/components/ui/attachment"
import { FileName } from "@denrei/kit/components/ui/file-name"
import { formatBytes } from "@denrei/kit/lib/format"
import { FileText, ImageIcon, Loader2, X } from "lucide-react"
import { memo, useEffect, useState } from "react"
import { Thumbnail as FileThumbnail } from "./timeline-items"
import type { PromptAttachment } from "./use-attachments"

const STATE_OF = { uploading: "uploading", ready: "done", failed: "error" } as const

type LocalThumbnailProps = { file: File }

function LocalThumbnail({ file }: LocalThumbnailProps) {
    const [url, setUrl] = useState<string>()

    useEffect(() => {
        const objectUrl = URL.createObjectURL(file)
        setUrl(objectUrl)
        return () => URL.revokeObjectURL(objectUrl)
    }, [file])

    return <img src={url} alt="" />
}

type ThumbnailProps = { workspace: string | undefined; file: File | null; fileId: string | null }

function Thumbnail({ workspace, file, fileId }: ThumbnailProps) {
    if (file) return <LocalThumbnail file={file} />
    return workspace && fileId ? <FileThumbnail workspace={workspace} fileId={fileId} /> : <ImageIcon />
}

export type PromptAttachmentsProps = {
    workspace?: string
    attachments: readonly PromptAttachment[]
    onRemove: (key: string) => void
}

export const PromptAttachments = memo(function PromptAttachments({
    workspace,
    attachments,
    onRemove,
}: PromptAttachmentsProps) {
    return (
        <AttachmentGroup className="w-full flex-wrap overflow-visible">
            {attachments.map(({ key, file, file_id, name, size_bytes, kind, status, problem }) => (
                <Attachment key={key} state={STATE_OF[status]} className="max-w-60 flex-nowrap">
                    <AttachmentMedia variant={kind === "image" && problem === null ? "image" : "icon"}>
                        {kind === "image" && problem === null ? (
                            <Thumbnail workspace={workspace} file={file} fileId={file_id} />
                        ) : status === "uploading" ? (
                            <Loader2 className="animate-spin" />
                        ) : kind === "image" ? (
                            <ImageIcon />
                        ) : (
                            <FileText />
                        )}
                    </AttachmentMedia>
                    <AttachmentContent>
                        <AttachmentTitle>
                            <FileName name={name} />
                        </AttachmentTitle>
                        <AttachmentDescription className="whitespace-normal group-data-[state=error]/attachment:text-error">
                            {problem ??
                                (status === "uploading"
                                    ? `${formatBytes(size_bytes)} · Uploading…`
                                    : formatBytes(size_bytes))}
                        </AttachmentDescription>
                    </AttachmentContent>
                    <AttachmentActions>
                        <AttachmentAction aria-label={`Remove ${name}`} onClick={() => onRemove(key)}>
                            <X />
                        </AttachmentAction>
                    </AttachmentActions>
                </Attachment>
            ))}
        </AttachmentGroup>
    )
})
