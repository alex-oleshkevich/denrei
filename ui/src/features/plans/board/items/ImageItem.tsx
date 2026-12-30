import type { ResolvedFile } from "@denrei/editor"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { cn } from "@denrei/kit/lib/utils"
import { ImageOff } from "lucide-react"
import { useEffect, useState } from "react"
import { useFileTransfer } from "@/lib/uploads"
import { useBoard } from "../board-ui"
import type { BoardItemProps } from "./StickyNote"

/** `null` when the file cannot be shown. */
export function useBoardFile(workspace: string, file_id: string | null) {
    const { resolveFile } = useFileTransfer(workspace)
    const [file, setFile] = useState<ResolvedFile | null>()

    useEffect(() => {
        let isCurrent = true
        const show = (next: ResolvedFile | null) => isCurrent && setFile(next)
        if (!file_id) show(null)
        else
            resolveFile(file_id).then(
                (found) => show(found ?? null),
                () => show(null),
            )
        return () => {
            isCurrent = false
        }
    }, [resolveFile, file_id])

    return file
}

export function ImageItem({ item: { body, file_id }, isSelected }: BoardItemProps) {
    const { workspace } = useBoard()
    const file = useBoardFile(workspace, file_id)
    return (
        <div
            className={cn(
                "min-w-0 flex-1 overflow-hidden rounded-md bg-band shadow-card",
                isSelected && "ring-2 ring-focus",
            )}
        >
            {file && <img src={file.url} alt={body.text ?? "Image"} draggable={false} className="size-full" />}
            {file === undefined && <Skeleton className="size-full" />}
            {file === null && (
                <span className="flex size-full items-center justify-center gap-1.5 p-2 text-fg-tertiary text-meta">
                    <ImageOff aria-hidden className="size-4 shrink-0" />
                    Image not available
                </span>
            )}
        </div>
    )
}
