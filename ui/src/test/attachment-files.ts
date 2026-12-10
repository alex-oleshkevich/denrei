import type { userEvent as UserEvent } from "storybook/test"

export const KIB = 1024
export const MIB = 1024 * KIB

export const PIXEL_PNG = Uint8Array.from(
    atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
    (char) => char.charCodeAt(0),
)

export const pixelPng = (name: string) => new File([PIXEL_PNG], name, { type: "image/png" })

export const fileOf = (name: string, type: string, bytes: number) => new File([new Uint8Array(bytes)], name, { type })

export async function pasteFiles({ paste }: Pick<typeof UserEvent, "paste">, files: File[]) {
    const clipboard = new DataTransfer()
    for (const file of files) clipboard.items.add(file)
    await paste(clipboard)
}
