import type { userEvent as UserEvent } from "storybook/test"

export const KIB = 1024
export const MIB = 1024 * KIB

export const fileOf = (name: string, type: string, bytes: number) => new File([new Uint8Array(bytes)], name, { type })

export async function pasteFiles({ paste }: Pick<typeof UserEvent, "paste">, files: File[]) {
    const clipboard = new DataTransfer()
    for (const file of files) clipboard.items.add(file)
    await paste(clipboard)
}
