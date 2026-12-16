import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { Lightbox, type LightboxImage, type LightboxProps } from "./lightbox"

const picture = (fill: string, width = 640, height = 400) =>
    `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${fill}"/><circle cx="${width / 2}" cy="${height / 2}" r="${height / 4}" fill="white"/></svg>`)}`

const images: LightboxImage[] = [
    { id: "a", name: "checkout-flow.png", url: picture("#6366f1") },
    { id: "b", name: "error-state.png", url: picture("#e5484d") },
    { id: "c", name: "mobile-layout.png", url: picture("#30a46c") },
]

const onClose = fn()

function Gallery({ initial, ...props }: Partial<LightboxProps> & { initial: number | null }) {
    const [index, setIndex] = useState(initial)
    return (
        <>
            <Button variant="outline" onClick={() => setIndex(0)}>
                Open gallery
            </Button>
            <Lightbox
                images={images}
                {...props}
                index={index}
                onIndexChange={setIndex}
                onClose={() => setIndex(null)}
            />
        </>
    )
}

const meta = preview.meta({
    title: "Components/Lightbox",
    tags: ["autodocs"],
    component: Lightbox,
    args: { images, index: 0, onIndexChange: fn(), onClose },
    render: () => <Gallery initial={0} />,
})

export const Open = meta.story({
    render: () => (
        <Gallery initial={0} images={images.map((image) => ({ ...image, url: `https://example.com/${image.name}` }))} />
    ),
})

export const Closed = meta.story({
    render: () => <Gallery initial={null} />,
})

export const ArrowKeysMoveAndWrap = meta.story({})

export const EscapeCloses = meta.story({})

export const SingleImage = meta.story({
    render: () => <Lightbox images={images.slice(0, 1)} index={0} onIndexChange={fn()} onClose={onClose} />,
})

export const LongName = meta.story({
    render: () => (
        <Lightbox
            images={[{ ...images[0], name: `${"very-long-screenshot-name-".repeat(8)}.png` } as LightboxImage]}
            index={0}
            onIndexChange={fn()}
            onClose={onClose}
        />
    ),
})

const largeImages: LightboxImage[] = [
    { id: "l1", name: "full-page-capture.png", url: picture("#6366f1", 3000, 2000) },
    { id: "l2", name: "second-capture.png", url: picture("#e5484d", 3000, 2000) },
]

export const LargeImageFit = meta.story({
    render: () => <Gallery initial={0} images={largeImages} />,
})

export const SmallImage = meta.story({
    render: () => <Gallery initial={0} images={[{ id: "s", name: "icon.png", url: picture("#30a46c", 120, 80) }]} />,
})

export const ZoomToggles = meta.story({
    render: () => <Gallery initial={0} images={largeImages} />,
})

export const ZoomedImagePansWithMouse = meta.story({
    render: () => <Gallery initial={0} images={largeImages} />,
})
