import type { BoardBody, TextAlign, TextSize } from "../board-data"

const sizeClass: Record<TextSize, string> = {
    small: "text-meta",
    medium: "text-ui",
    large: "text-subtitle font-normal",
    title: "text-poster",
    display: "text-poster-lg",
}
const alignClass: Record<TextAlign, string> = { left: "text-left", center: "text-center", right: "text-right" }

export const textStyle = ({ size = "medium", align = "center", is_bold }: BoardBody) => [
    sizeClass[size],
    alignClass[align],
    is_bold && "font-semibold",
]
