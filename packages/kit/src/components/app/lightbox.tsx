import { Download } from "lucide-react"
import { memo, useEffect } from "react"
import { safeUrl } from "../../lib/safe-url"
import { Button } from "../ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog"

export type LightboxImage = { id: string; name: string; url: string }

export type LightboxProps = {
    images: readonly LightboxImage[]
    /** Index into `images`, or null when closed. */
    index: number | null
    onIndexChange: (index: number) => void
    onClose: () => void
}

export const Lightbox = memo(function Lightbox({ images, index, onIndexChange, onClose }: LightboxProps) {
    const image = index === null ? undefined : images[index]

    useEffect(() => {
        if (index === null || !image) return
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "ArrowLeft") onIndexChange((index - 1 + images.length) % images.length)
            else if (event.key === "ArrowRight") onIndexChange((index + 1) % images.length)
            else return
            event.preventDefault()
        }
        window.addEventListener("keydown", onKey, true)
        return () => window.removeEventListener("keydown", onKey, true)
    }, [index, image, images.length, onIndexChange])

    return (
        <Dialog open={image !== undefined} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-h-[calc(100vh-2rem)] w-fit max-w-[calc(100vw-2rem)] gap-3 bg-popover sm:max-w-[calc(100vw-2rem)]">
                {image && index !== null && (
                    <>
                        <DialogHeader className="flex-row items-center gap-3 pr-10">
                            <DialogTitle className="min-w-0 truncate text-fg-primary">{image.name}</DialogTitle>
                            {images.length > 1 && (
                                <span className="tabular shrink-0 text-fg-tertiary text-ui">
                                    {index + 1} / {images.length}
                                </span>
                            )}
                            <Button
                                variant="ghost"
                                size="sm"
                                className="ml-auto shrink-0"
                                render={<a href={safeUrl(image.url)} download={image.name} />}
                            >
                                <Download /> Download
                            </Button>
                        </DialogHeader>
                        <img
                            src={image.url}
                            alt={image.name}
                            className="mx-auto max-h-[calc(100vh-9rem)] max-w-full rounded-lg object-contain"
                        />
                    </>
                )}
            </DialogContent>
        </Dialog>
    )
})
