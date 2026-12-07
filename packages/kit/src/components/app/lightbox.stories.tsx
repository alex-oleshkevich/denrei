import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { Lightbox, type LightboxImage, type LightboxProps } from "./lightbox"

const picture = (fill: string) =>
    `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="${fill}"/></svg>`)}`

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
        await waitFor(async () => expect(await screen.findByText("2 / 3")).toBeVisible())
        await userEvent.keyboard("{ArrowLeft}{ArrowLeft}")
        await waitFor(async () => expect(await screen.findByText("3 / 3")).toBeVisible())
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
