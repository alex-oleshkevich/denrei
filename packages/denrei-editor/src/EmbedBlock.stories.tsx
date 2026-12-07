import { expect, fn, waitFor } from "storybook/test"
import preview from "../.storybook/preview"
import { EmbedBlock } from "./EmbedBlock"

const meta = preview.meta({
    title: "Components/Embed block",
    tags: ["autodocs"],
    component: EmbedBlock,
    args: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", onRemove: fn() },
    decorators: [
        (Story) => (
            <div className="max-w-xl">
                <Story />
            </div>
        ),
    ],
})

const findFrame = (canvasElement: HTMLElement) =>
    waitFor(() => {
        const frame = canvasElement.querySelector("iframe")
        expect(frame).toBeInTheDocument()
        return frame
    })

const expectSandboxedFrame = async (canvasElement: HTMLElement, src: string) => {
    const frame = await findFrame(canvasElement)
    await expect(frame).toHaveAttribute("src", src)
    await expect(frame).toHaveAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation allow-popups")
    await expect(frame).toHaveAttribute("referrerpolicy", "strict-origin-when-cross-origin")
    await expect(frame).toHaveAttribute("loading", "lazy")
}

export const YouTube = meta.story({
    play: async ({ canvas, canvasElement }) => {
        await expectSandboxedFrame(canvasElement, "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ")
        await expect(canvas.getByRole("link", { name: /youtube\.com\/watch/ })).toBeInTheDocument()
    },
})

export const YouTubeDark = meta.story({ ...YouTube.input, name: "YouTube dark", globals: { theme: "dark" } })

export const Vimeo = meta.story({
    args: { url: "https://vimeo.com/76979871" },
    play: async ({ canvasElement }) => {
        await expectSandboxedFrame(canvasElement, "https://player.vimeo.com/video/76979871")
    },
})

export const Loom = meta.story({
    args: { url: "https://www.loom.com/share/0123456789abcdef0123456789abcdef" },
    play: async ({ canvasElement }) => {
        await expectSandboxedFrame(canvasElement, "https://www.loom.com/embed/0123456789abcdef0123456789abcdef")
    },
})

export const Figma = meta.story({
    args: { url: "https://www.figma.com/design/AbCdEfGhIjKlMn/Checkout-flow?node-id=1-2" },
    play: async ({ canvasElement }) => {
        await expect((await findFrame(canvasElement))?.src).toContain("https://www.figma.com/embed?")
    },
})

export const LongUrl = meta.story({
    name: "Long URL",
    args: { url: `https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=${"PL".repeat(80)}` },
    play: async ({ canvasElement }) => {
        await expect(canvasElement.scrollWidth).toBeLessThanOrEqual(canvasElement.clientWidth)
    },
})

export const KeepAsLinkPrompt = meta.story({
    name: "Keep as link prompt",
    args: { isFresh: true, onKeepLink: fn() },
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Keep as link" }))
        await expect(args.onKeepLink).toHaveBeenCalledOnce()
    },
})

export const Controls = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await expect(canvas.getByRole("link", { name: "Open on YouTube" })).toHaveAttribute(
            "href",
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        )
        await userEvent.click(canvas.getByRole("button", { name: "Delete embed" }))
        await expect(args.onRemove).toHaveBeenCalledOnce()
    },
})

export const Unsupported = meta.story({
    args: { url: "javascript:alert(1)" },
    play: async ({ canvasElement }) => {
        await expect(canvasElement.querySelector("iframe")).toBeNull()
    },
})
