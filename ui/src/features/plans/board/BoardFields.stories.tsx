import type { Hue } from "@denrei/kit/components/app/initial-mark"
import { useState } from "react"
import type { BoardShape } from "@/commands/plan-board-commands"
import preview from "../../../../.storybook/preview"
import type { BoardBody } from "./board-data"
import { HueField } from "./HueField"
import { ArrowStyleField, ShapeField, TextStyleField } from "./StyleFields"

type FieldsProps = { value: BoardBody; field: "color" | "text" | "arrow" | "shape" }

/** What the menus of the selection bar hold. */
function Fields({ value: start, field }: FieldsProps) {
    const [value, setValue] = useState(start)
    const change = (next: BoardBody) => setValue({ ...value, ...next })
    return (
        <div className="w-fit max-w-78 rounded-lg border border-line-secondary bg-popover p-3">
            {field === "color" && (
                <HueField value={value.hue} isOptional onChange={(hue: Hue | undefined) => change({ hue })} />
            )}
            {field === "text" && <TextStyleField value={value} onChange={change} />}
            {field === "arrow" && <ArrowStyleField value={value} onChange={change} />}
            {field === "shape" && (
                <ShapeField value={value.shape} onChange={(shape: BoardShape) => change({ shape })} />
            )}
        </div>
    )
}

const meta = preview.meta({
    title: "Blocks/Plans/BoardFields",
    component: Fields,
    args: { value: {}, field: "color" },
})

export const NoColor = meta.story({})

export const Color = meta.story({ args: { value: { hue: "teal" } } })

export const TextStyle = meta.story({ args: { field: "text", value: { size: "large", align: "left", is_bold: true } } })

export const ArrowStyle = meta.story({ args: { field: "arrow" } })

export const Shape = meta.story({ args: { field: "shape", value: { shape: "decision" } } })
