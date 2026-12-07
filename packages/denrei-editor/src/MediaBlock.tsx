import { Lightbox } from "@denrei/kit/components/app/lightbox"
import { Button } from "@denrei/kit/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@denrei/kit/components/ui/tooltip"
import { safeUrl } from "@denrei/kit/lib/safe-url"
import { cn } from "@denrei/kit/lib/utils"
import { AlertCircle, Download, Expand, File, Loader2, Trash2 } from "lucide-react"
import { type ComponentProps, memo, type ReactNode, useEffect, useState } from "react"
import type { ResolvedFile, ResolveFile } from "./types"

export type MediaState = "ready" | "pending" | "error"

export type MediaBlockProps = {
    fileId: string
    name: string
    state?: MediaState
    resolveFile?: ResolveFile
    onRemove?: () => void
}

const SIZE_UNITS = ["B", "KB", "MB", "GB"]
const SIZE_STEP = 1024

export function formatSize(bytes: number) {
    let unit = 0
    let value = bytes
    while (value >= SIZE_STEP && unit < SIZE_UNITS.length - 1) {
        value /= SIZE_STEP
        unit += 1
    }
    return `${unit === 0 ? value : value.toFixed(1)} ${SIZE_UNITS[unit]}`
}

function useResolvedFile(fileId: string, isReady: boolean, resolveFile?: ResolveFile) {
    const [file, setFile] = useState<ResolvedFile | null | undefined>()

    useEffect(() => {
        if (!isReady || !resolveFile) return
        let isCurrent = true
        resolveFile(fileId).then(
            (resolved) => isCurrent && setFile(resolved ?? null),
            () => isCurrent && setFile(null),
        )
        return () => {
            isCurrent = false
        }
    }, [fileId, isReady, resolveFile])

    return file
}

function Row({
    icon,
    name,
    detail,
    tone,
    children,
}: {
    icon: ReactNode
    name: string
    detail?: ReactNode
    tone?: "error"
    children?: ReactNode
}) {
    return (
        <div
            data-slot="media-frame"
            className={cn(
                "flex min-w-0 items-center gap-2 rounded-card border border-line-secondary bg-card px-3 py-2 text-ui [&_svg]:size-4 [&_svg]:shrink-0",
                tone === "error" ? "text-error" : "text-fg-secondary",
            )}
        >
            {icon}
            <span className="min-w-0 flex-1 truncate text-fg-primary">{name}</span>
            {detail && <span className="shrink-0 text-fg-tertiary">{detail}</span>}
            {children}
        </div>
    )
}

const noop = () => {}

function ToolButton({ label, children, ...props }: ComponentProps<typeof Button> & { label: string }) {
    return (
        <Tooltip>
            <TooltipTrigger
                render={
                    <Button variant="ghost" size="icon-sm" aria-label={label} {...props}>
                        {children}
                    </Button>
                }
            />
            <TooltipContent>{label}</TooltipContent>
        </Tooltip>
    )
}

type MediaToolbarProps = {
    file: ResolvedFile
    onView?: () => void
    onDelete?: () => void
    isOverlay?: boolean
}

const MediaToolbar = memo(function MediaToolbar({ file, onView, onDelete, isOverlay = true }: MediaToolbarProps) {
    const url = safeUrl(file.url)

    return (
        <div
            data-slot="media-toolbar"
            contentEditable={false}
            className={cn(
                "flex shrink-0 items-center gap-1",
                isOverlay && "absolute top-2 right-2 rounded-lg bg-popover/90",
            )}
        >
            {onView && (
                <ToolButton label={`View ${file.name}`} onClick={onView}>
                    <Expand />
                </ToolButton>
            )}
            {url && (
                <ToolButton label={`Download ${file.name}`} render={<a href={url} download={file.name} />}>
                    <Download />
                </ToolButton>
            )}
            {onDelete && (
                <ToolButton label={`Delete ${file.name}`} onClick={onDelete}>
                    <Trash2 />
                </ToolButton>
            )}
        </div>
    )
})

function Framed({ children, toolbar }: { children: ReactNode; toolbar: ReactNode }) {
    return (
        <div data-slot="media-frame" className="relative w-fit max-w-full">
            {children}
            {toolbar}
        </div>
    )
}

function LoadedMedia({ file, fileId, onRemove }: { file: ResolvedFile; fileId: string; onRemove?: () => void }) {
    const [isViewing, setViewing] = useState(false)

    if (file.mime.startsWith("image/"))
        return (
            <Framed toolbar={<MediaToolbar file={file} onView={() => setViewing(true)} onDelete={onRemove} />}>
                <img
                    src={file.url}
                    alt={file.name}
                    loading="lazy"
                    className="max-h-96 max-w-full rounded-card border border-line-secondary"
                />
                {isViewing && (
                    <Lightbox
                        images={[{ id: fileId, name: file.name, url: file.url }]}
                        index={0}
                        onIndexChange={noop}
                        onClose={() => setViewing(false)}
                    />
                )}
            </Framed>
        )
    if (file.mime.startsWith("video/"))
        return (
            <Framed toolbar={<MediaToolbar file={file} onDelete={onRemove} />}>
                {/* biome-ignore lint/a11y/useMediaCaption: user uploads carry no caption track */}
                <video
                    src={file.url}
                    controls
                    preload="metadata"
                    aria-label={file.name}
                    className="max-h-96 max-w-full rounded-card"
                />
            </Framed>
        )
    if (file.mime.startsWith("audio/"))
        return (
            <div data-slot="media-frame" className="flex items-center gap-1">
                {/* biome-ignore lint/a11y/useMediaCaption: user uploads carry no caption track */}
                <audio src={file.url} controls preload="metadata" aria-label={file.name} className="min-w-0 flex-1" />
                <MediaToolbar file={file} onDelete={onRemove} isOverlay={false} />
            </div>
        )

    return (
        <Row icon={<File />} name={file.name} detail={formatSize(file.size)}>
            <MediaToolbar file={file} onDelete={onRemove} isOverlay={false} />
        </Row>
    )
}

export function MediaBlock({ fileId, name, state = "ready", resolveFile, onRemove }: MediaBlockProps) {
    const file = useResolvedFile(fileId, state === "ready", resolveFile)

    if (state === "pending" || (state === "ready" && resolveFile && file === undefined))
        return (
            <Row
                icon={<Loader2 className="animate-spin" />}
                name={name}
                detail={state === "pending" ? "Uploading…" : undefined}
            />
        )

    if (state === "error" || file === null)
        return (
            <Row
                icon={<AlertCircle />}
                name={name}
                detail={state === "error" ? "Upload failed" : "File unavailable"}
                tone="error"
            >
                {onRemove && (
                    <button
                        type="button"
                        onClick={onRemove}
                        className="shrink-0 rounded-sm text-ui underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-focus"
                    >
                        Remove
                    </button>
                )}
            </Row>
        )

    if (!file) return <Row icon={<File />} name={name} />

    return <LoadedMedia file={file} fileId={fileId} onRemove={onRemove} />
}
