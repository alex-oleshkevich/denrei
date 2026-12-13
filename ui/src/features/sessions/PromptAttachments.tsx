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
import type { PromptAttachment } from "./use-attachments"

const STATE_OF = { uploading: "uploading", ready: "done", failed: "error" } as const

type ThumbnailProps = { file: File }

function Thumbnail({ file }: ThumbnailProps) {
    const [url, setUrl] = useState<string>()

    useEffect(() => {
        const objectUrl = URL.createObjectURL(file)
        setUrl(objectUrl)
        return () => URL.revokeObjectURL(objectUrl)
    }, [file])

    return <img src={url} alt="" />
}

export type PromptAttachmentsProps = {
    attachments: readonly PromptAttachment[]
    onRemove: (key: string) => void
}

export const PromptAttachments = memo(function PromptAttachments({ attachments, onRemove }: PromptAttachmentsProps) {
    return (
        <AttachmentGroup className="w-full flex-wrap overflow-visible">
            {attachments.map(({ key, file, kind, status, problem }) => (
                <Attachment key={key} state={STATE_OF[status]} className="max-w-60 flex-nowrap">
                    <AttachmentMedia variant={kind === "image" && problem === null ? "image" : "icon"}>
                        {kind === "image" && problem === null ? (
                            <Thumbnail file={file} />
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
                            <FileName name={file.name} />
                        </AttachmentTitle>
                        <AttachmentDescription className="whitespace-normal group-data-[state=error]/attachment:text-error">
                            {problem ??
                                (status === "uploading"
                                    ? `${formatBytes(file.size)} · Uploading…`
                                    : formatBytes(file.size))}
                        </AttachmentDescription>
                    </AttachmentContent>
                    <AttachmentActions>
                        <AttachmentAction aria-label={`Remove ${file.name}`} onClick={() => onRemove(key)}>
                            <X />
                        </AttachmentAction>
                    </AttachmentActions>
                </Attachment>
            ))}
        </AttachmentGroup>
    )
})
