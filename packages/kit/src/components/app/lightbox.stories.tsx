import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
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
    play: async () => {
        const dialog = await screen.findByRole("dialog", { name: "checkout-flow.png" })
        await waitFor(() => expect(dialog).toBeVisible())
        await waitFor(() => expect(screen.getByText("1 / 3")).toBeVisible())
        await expect(screen.getByRole("link", { name: "Download" })).toHaveAttribute("download", "checkout-flow.png")
    },
})

export const Closed = meta.story({
    render: () => <Gallery initial={null} />,
    play: async ({ canvas, userEvent }) => {
        await expect(screen.queryByRole("dialog")).toBeNull()
        await userEvent.click(canvas.getByRole("button", { name: "Open gallery" }))
        const dialog = await screen.findByRole("dialog")
        await waitFor(() => expect(dialog).toBeVisible())
    },
})

export const ArrowKeysMoveAndWrap = meta.story({
    play: async ({ userEvent }) => {
        await screen.findByRole("dialog")
        await userEvent.keyboard("{ArrowRight}")
        await waitFor(() => expect(screen.getByText("2 / 3")).toBeVisible())
        await userEvent.keyboard("{ArrowLeft}{ArrowLeft}")
        await waitFor(() => expect(screen.getByText("3 / 3")).toBeVisible())
    },
})

export const EscapeCloses = meta.story({
    play: async ({ userEvent }) => {
        await screen.findByRole("dialog")
        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    },
})

export const SingleImage = meta.story({
    render: () => <Lightbox images={images.slice(0, 1)} index={0} onIndexChange={fn()} onClose={onClose} />,
    play: async () => {
        await screen.findByRole("dialog")
        await expect(screen.queryByText(/ \/ /)).toBeNull()
    },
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
    play: async () => {
        const dialog = await screen.findByRole("dialog")
        await waitFor(() => expect(dialog).toBeVisible())
    },
})

const largeImages: LightboxImage[] = [
    { id: "l1", name: "full-page-capture.png", url: picture("#6366f1", 3000, 2000) },
    { id: "l2", name: "second-capture.png", url: picture("#e5484d", 3000, 2000) },
]

export const LargeImageFit = meta.story({
    render: () => <Gallery initial={0} images={largeImages} />,
    play: async () => {
        const dialog = await screen.findByRole("dialog")
        const image = await screen.findByRole("img", { name: "full-page-capture.png" })
        await waitFor(() => expect(image.getBoundingClientRect().width).toBeGreaterThan(640))
        await waitFor(() => expect(dialog.getBoundingClientRect().width).toBeGreaterThan(window.innerWidth * 0.6))
    },
})

export const SmallImage = meta.story({
    render: () => <Gallery initial={0} images={[{ id: "s", name: "icon.png", url: picture("#30a46c", 120, 80) }]} />,
    play: async () => {
        const image = await screen.findByRole("img", { name: "icon.png" })
        await waitFor(() => expect(image.getBoundingClientRect().width).toBe(120))
    },
})

export const ZoomToggles = meta.story({
    render: () => <Gallery initial={0} images={largeImages} />,
    play: async ({ userEvent }) => {
        const image = await screen.findByRole("img", { name: "full-page-capture.png" })
        await userEvent.click(await screen.findByRole("button", { name: "Zoom in" }))
        await expect(screen.getByRole("button", { name: "Zoom out" })).toBeInTheDocument()
        await waitFor(() => expect(image.getBoundingClientRect().width).toBe(3000))
        await userEvent.keyboard("{ArrowRight}")
        await waitFor(() => expect(screen.getByRole("button", { name: "Zoom in" })).toBeVisible())
        await userEvent.click(screen.getByRole("button", { name: "Zoom in" }))
        await userEvent.click(screen.getByRole("button", { name: "Zoom out" }))
        await expect(screen.getByRole("button", { name: "Zoom in" })).toBeVisible()
        await waitFor(() => expect(image.getBoundingClientRect().width).toBeLessThan(3000))
    },
})

export const ZoomedImagePansWithMouse = meta.story({
    render: () => <Gallery initial={0} images={largeImages} />,
    play: async ({ userEvent }) => {
        await userEvent.click(await screen.findByRole("button", { name: "Zoom in" }))
        const image = await screen.findByRole("img", { name: "full-page-capture.png" })
        await waitFor(() => expect(image.getBoundingClientRect().width).toBe(3000))
        const viewport = image.closest("button")?.parentElement as HTMLElement
        const { left, top } = viewport.getBoundingClientRect()
        const [x, y] = [left + 200, top + 200]
        await userEvent.pointer([
            { keys: "[MouseLeft>]", target: viewport, coords: { clientX: x, clientY: y } },
            { target: viewport, coords: { clientX: x - 120, clientY: y - 80 } },
            { keys: "[/MouseLeft]", target: viewport, coords: { clientX: x - 120, clientY: y - 80 } },
        ])
        await waitFor(() => expect(viewport.scrollLeft).toBe(120))
        await expect(viewport.scrollTop).toBe(80)
        await expect(screen.getByRole("button", { name: "Zoom out" })).toBeVisible()
    },
})
