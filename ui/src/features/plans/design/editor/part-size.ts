import type { CSSProperties } from "react"
import type { CatalogEntry, Direction } from "../catalog/catalog-types"
import type { PartValue } from "../design-types"

export type SizeName = "width" | "height"

/** Fill, fit, or a number of pixels. Without a size the component decides. */
type PartSize = "fill" | "fit" | number

export const sizeOf = (props: Record<string, PartValue>, name: SizeName): PartSize | undefined => {
    const size = props[name]
    return size === "fill" || size === "fit" || typeof size === "number" ? size : undefined
}

export function sizeStyle(
    props: Record<string, PartValue>,
    direction: Direction,
    entry: Pick<CatalogEntry, "width">,
): CSSProperties {
    const width = sizeOf(props, "width") ?? (direction === "column" && entry.width === "fit" ? "fit" : undefined)
    const height = sizeOf(props, "height")
    const along = direction === "row" ? width : height
    const style: CSSProperties = {}

    if (width === "fill" && direction === "column") style.width = "100%"
    if (width === "fit") Object.assign(style, { width: "fit-content", maxWidth: "100%" })
    if (typeof width === "number") style.width = width

    if (height === "fill" && direction === "row") style.alignSelf = "stretch"
    if (height === "fit") style.height = "fit-content"
    if (typeof height === "number") style.height = height

    if (along === "fill") return { ...style, flex: "1 1 0%", minWidth: 0 }
    if (along !== undefined) return { ...style, flex: "none" }
    return style
}
