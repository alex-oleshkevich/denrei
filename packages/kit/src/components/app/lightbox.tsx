import { Download } from "lucide-react"
import { memo, useEffect, useState } from "react"
import { safeUrl } from "../../lib/safe-url"
import { cn } from "../../lib/utils"
import { buttonVariants } from "../ui/button"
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
            <DialogContent className="max-h-[calc(100vh-2rem)] w-max max-w-[calc(100vw-2rem)] gap-3 bg-popover sm:max-w-[calc(100vw-2rem)]">
                {image && index !== null && (
                    <>
                        <DialogHeader className="flex-row items-center gap-3 pr-10">
                            <DialogTitle className="min-w-0 truncate text-fg-primary">{image.name}</DialogTitle>
                            {images.length > 1 && (
                                <span className="tabular shrink-0 text-fg-tertiary text-ui">
                                    {index + 1} / {images.length}
                                </span>
                            )}
                            <a
                                href={safeUrl(image.url)}
                                download={image.name}
                                className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "ml-auto shrink-0")}
                            >
                                <Download /> Download
                            </a>
                        </DialogHeader>
                        <ZoomableImage key={image.id} image={image} />
                    </>
                )}
            </DialogContent>
        </Dialog>
    )
})

function ZoomableImage({ image }: { image: LightboxImage }) {
    const [zoomed, setZoomed] = useState(false)

    return (
        <div className="max-h-[calc(100vh-9rem)] max-w-[calc(100vw-4rem)] overflow-auto rounded-lg">
            <button
                type="button"
                aria-label={zoomed ? "Zoom out" : "Zoom in"}
                onClick={() => setZoomed(!zoomed)}
                className={cn("mx-auto block", zoomed ? "cursor-zoom-out" : "cursor-zoom-in")}
            >
                <img
                    src={image.url}
                    alt={image.name}
                    className={cn(
                        "block object-contain",
                        zoomed ? "max-w-none" : "max-h-[calc(100vh-9rem)] max-w-[calc(100vw-4rem)]",
                    )}
                />
            </button>
        </div>
    )
}
