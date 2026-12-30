import type { UploadFile } from "@denrei/editor"
import { toast } from "@denrei/kit/components/ui/toast"
import { apiErrorMessage } from "@/lib/api"
import type { Board } from "./board"
import type { BoardItem, Point } from "./board-data"
import { newItem, patchItems, topOf } from "./board-edits"
import { type Size, STICKY_SIZE, snap } from "./geometry"

const MAX_IMAGE_WIDTH = 400
const IMAGE_GAP = 32

export type BoardImages = ReturnType<typeof createBoardImages>

async function sizeOfImage(file: File): Promise<Size> {
    const url = URL.createObjectURL(file)
    try {
        const image = new Image()
        image.src = url
        await image.decode()
        return { w: image.naturalWidth || STICKY_SIZE, h: image.naturalHeight || STICKY_SIZE }
    } finally {
        URL.revokeObjectURL(url)
    }
}

const fitted = ({ w, h }: Size): Size => {
    const scale = Math.min(1, MAX_IMAGE_WIDTH / w)
    return { w: Math.round(w * scale), h: Math.round(h * scale) }
}

export const imageFiles = (data: DataTransfer | null) =>
    [...(data?.files ?? [])].filter(({ type }) => type.startsWith("image/"))

function pickImages(isMultiple: boolean, onPick: (files: File[]) => void) {
    const input = document.createElement("input")
    input.type = "file"
    input.accept = "image/*"
    input.multiple = isMultiple
    input.addEventListener("change", () => onPick([...(input.files ?? [])]))
    input.click()
}

export function createBoardImages(board: Board, upload: UploadFile) {
    const uploadAll = async (files: readonly File[]) => {
        board.ui.set({ isUploading: true })
        try {
            return await Promise.all(
                files.map(async (file) => {
                    const drawn = await sizeOfImage(file)
                    return { name: file.name, drawn, ...(await upload(file)) }
                }),
            )
        } catch (failure) {
            toast.add({ title: `Could not add the image. ${apiErrorMessage(failure)}`, type: "error" })
            return []
        } finally {
            board.ui.set({ isUploading: false })
        }
    }

    const add = async (files: readonly File[], at: Point = board.viewCenter()) => {
        const stored = await uploadAll(files)
        const z = topOf(board.items())
        let { x } = at
        const images = stored.map(({ name, drawn, file_id }, index): BoardItem => {
            const size = fitted(drawn)
            const box = { x: snap(x), y: snap(at.y), ...size }
            x += size.w + IMAGE_GAP
            return { ...newItem("image", { text: name, drawn }, box, z + index), file_id }
        })
        if (images.length > 0) void board.add(images)
    }

    return {
        add,
        pick: (at?: Point) => pickImages(true, (files) => void add(files, at)),
        replace: (id: string) =>
            pickImages(false, async (files) => {
                const [image] = await uploadAll(files)
                const old = board.itemOf(id)
                if (!image || !old) return
                const h = Math.round((old.w * image.drawn.h) / image.drawn.w)
                const body = { ...old.body, text: image.name, drawn: image.drawn }
                void board.edit(patchItems([old], new Set([id]), () => ({ body, h, file_id: image.file_id })))
            }),
        resetSize: (id: string) => {
            const drawn = board.itemOf(id)?.body.drawn
            if (drawn) void board.edit(patchItems(board.items(), new Set([id]), () => drawn))
        },
    }
}
