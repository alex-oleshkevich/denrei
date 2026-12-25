import { Button } from "@denrei/kit/components/ui/button"
import { Loader2, TriangleAlert, X } from "lucide-react"
import type { Upload } from "./plan-references-data"

export type UploadRowProps = { upload: Upload; onRetry: () => void; onDismiss: () => void }

export function UploadRow({ upload: { file, error }, onRetry, onDismiss }: UploadRowProps) {
    return (
        <li className="flex items-start gap-3 py-2">
            <span className="grid h-10 w-14 shrink-0 place-items-center rounded-md border border-line-secondary bg-band text-fg-tertiary">
                {error ? (
                    <TriangleAlert aria-hidden className="size-4 text-error" />
                ) : (
                    <Loader2 aria-hidden className="size-4 animate-spin" />
                )}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-ui">
                <span className="h-5 truncate text-fg-primary">{file.name}</span>
                {error ? (
                    <p role="alert" className="break-words text-error">
                        {error}
                    </p>
                ) : (
                    <p role="status" className="text-fg-tertiary">
                        Uploading…
                    </p>
                )}
            </div>
            {error && (
                <>
                    <Button variant="outline" size="sm" onClick={onRetry}>
                        Retry
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label={`Dismiss ${file.name}`} onClick={onDismiss}>
                        <X />
                    </Button>
                </>
            )}
        </li>
    )
}
