import type { Mockup, MockupComment } from "../design-types"
import { ownComponentOf, ownIdOf } from "../own-components"

export type CommentPlace = Pick<MockupComment, "part_id" | "x" | "y">

export const SCREEN_CENTER: CommentPlace = { part_id: null, x: 0.5, y: 0.5 }

export const isPartGone = ({ content }: Pick<Mockup, "content">, { part_id }: Pick<MockupComment, "part_id">) =>
    part_id !== null && content.parts?.[part_id] === undefined

const share = (at: number, start: number, length: number) => Math.min(1, Math.max(0, (at - start) / length))

const placeIn = (box: DOMRect, clientX: number, clientY: number) => ({
    x: share(clientX, box.left, box.width),
    y: share(clientY, box.top, box.height),
})

/** The innermost part under a point. A stack only holds other parts, so between them the comment is on the screen. */
export function commentPlaceAt(
    screen: Element,
    content: Mockup["content"],
    clientX: number,
    clientY: number,
): CommentPlace {
    // The screen is inert, so the browser finds nothing under the pointer. A part comes after the one it is in.
    const part = Array.from(screen.querySelectorAll<HTMLElement>("[data-part]"))
        .reverse()
        .find((element) => {
            const { left, right, top, bottom } = element.getBoundingClientRect()
            const isUnder = clientX >= left && clientX <= right && clientY >= top && clientY <= bottom
            return isUnder && content.parts?.[element.dataset.part ?? ""]?.type !== "Stack"
        })
    const box = (part ?? screen).getBoundingClientRect()
    return { part_id: part?.dataset.part ?? null, ...placeIn(box, clientX, clientY) }
}

/** Where a comment is on the screen, from 0 to 1. */
export function commentPosition(screen: Element, { part_id, x, y }: CommentPlace) {
    const part = part_id !== null && screen.querySelector(`[data-part="${CSS.escape(part_id)}"]`)
    if (!part) return { x, y }

    const box = part.getBoundingClientRect()
    return placeIn(screen.getBoundingClientRect(), box.left + x * box.width, box.top + y * box.height)
}

/** What an agent gets to work through the open comments. */
export function applyCommentsText({ key, name, content, comments }: Mockup, components: readonly Mockup[]): string {
    const placeName = ({ part_id }: MockupComment) => {
        const type = part_id !== null && content.parts?.[part_id]?.type
        if (!type) return part_id === null ? "The screen" : "A part that is gone"
        return `${ownIdOf(type) ? (ownComponentOf(type, components)?.name ?? "Component") : type} (${part_id})`
    }
    const lines = comments
        .filter(({ is_resolved }) => !is_resolved)
        .map((comment) => `- ${placeName(comment)}: ${comment.body.replace(/\s+/g, " ")}`)
    return `Apply these comments to ${key} “${name}”, then resolve them:\n${lines.join("\n")}`
}
