import { File as FileIcon, Loader2, X } from "lucide-react"
import { formatBytes } from "../../lib/format"
import { safeUrl } from "../../lib/safe-url"

export type Attachment = { id: string; name: string; size: number; isImage: boolean; url?: string }

export type AttachmentChipProps = { name: string; isUploading?: boolean; onRemove: () => void }

export function AttachmentChip({ name, isUploading, onRemove }: AttachmentChipProps) {
    return (
        <span className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-line-secondary bg-band py-0.5 pr-0.5 pl-2.5 text-fg-secondary text-meta">
            {isUploading ? (
                <Loader2 className="size-3.5 shrink-0 animate-spin" />
            ) : (
                <FileIcon className="size-3.5 shrink-0" />
            )}
            <span className="min-w-0 truncate">{name}</span>
            <button
                type="button"
                aria-label={`Remove ${name}`}
                onClick={onRemove}
                className="press-shrink grid size-5 shrink-0 place-items-center rounded-full outline-none hover:bg-line-secondary focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:size-7.5"
            >
                <X className="size-3.5" />
            </button>
        </span>
    )
}

export type AttachmentGalleryProps = { attachments: readonly Attachment[] }

export function AttachmentGallery({ attachments }: AttachmentGalleryProps) {
    const images = attachments.filter((attachment) => attachment.isImage)
    const files = attachments.filter((attachment) => !attachment.isImage)

    return (
        <div className="mt-2 flex flex-col gap-2">
            {images.length > 0 && (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,12rem))] gap-2">
                    {images.map((image) => (
                        <a
                            key={image.id}
                            href={safeUrl(image.url)}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={safeUrl(image.url) ? `Open ${image.name}` : undefined}
                            className="press-shrink block aspect-[16/10] rounded-card border border-line-secondary bg-band outline-none focus-visible:ring-2 focus-visible:ring-focus"
                        >
                            {image.url && (
                                <img
                                    src={image.url}
                                    alt={image.name}
                                    loading="lazy"
                                    className="size-full rounded-[inherit] object-cover"
                                />
                            )}
                        </a>
                    ))}
                </div>
            )}
            {files.map((file) => (
                <a
                    key={file.id}
                    href={safeUrl(file.url)}
                    download={file.name}
                    className="press-row flex min-w-0 items-center gap-2 rounded-card border border-line-secondary bg-card px-3 py-2 text-ui outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                    <FileIcon className="size-4 shrink-0 text-fg-tertiary" />
                    <span className="min-w-0 flex-1 truncate text-fg-primary">{file.name}</span>
                    <span className="shrink-0 text-fg-tertiary">{formatBytes(file.size)}</span>
                </a>
            ))}
        </div>
    )
}
