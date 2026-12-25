import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { catalogEntry } from "../catalog/catalog"
import type { Direction } from "../catalog/catalog-types"
import type { Part, PartValue } from "../design-types"
import { useEditor } from "./editor-state"
import { frameOf, partElement } from "./measure"
import { NumberField, OptionRow } from "./OptionField"
import { type SizeName, sizeOf } from "./part-size"

const MAX_SIZE_PX = 4000
const SIZES = [
    { value: "fill", label: "Fill" },
    { value: "fit", label: "Fit" },
    { value: "fixed", label: "Fixed" },
] as const

const ROWS: readonly { name: SizeName; label: string }[] = [
    { name: "width", label: "Width" },
    { name: "height", label: "Height" },
]

export type SizeFieldsProps = Pick<Part, "type" | "props"> & {
    mockup_id: string
    part_id: string
    /** Which way the parts around it run. */
    direction: Direction
    onChange: (props: Record<string, PartValue | null>) => void
}

export function SizeFields({ mockup_id, part_id, type, props, direction, onChange }: SizeFieldsProps) {
    const editor = useEditor()
    const fillsColumn = direction === "column" && catalogEntry(type)?.width !== "fit"

    /** A fixed size starts from how the part looks now. */
    const drawnSize = (name: SizeName) => {
        const frame = frameOf(editor.root.current, mockup_id)
        const element = frame && partElement(frame, part_id)
        return element ? element[name === "width" ? "offsetWidth" : "offsetHeight"] : 0
    }

    return ROWS.map(({ name, label }) => {
        const size = sizeOf(props, name) ?? (name === "width" && fillsColumn ? "fill" : "fit")
        return (
            <OptionRow key={name} label={label}>
                <OptionSelect
                    label={label}
                    value={typeof size === "number" ? "fixed" : size}
                    options={SIZES}
                    onChange={(next) => onChange({ [name]: next === "fixed" ? Math.max(1, drawnSize(name)) : next })}
                    className="flex-1"
                />
                {typeof size === "number" && (
                    <div className="w-16 shrink-0">
                        <NumberField
                            label={`${label} in pixels`}
                            value={size}
                            min={1}
                            max={MAX_SIZE_PX}
                            onSave={(next) => onChange({ [name]: next })}
                        />
                    </div>
                )}
            </OptionRow>
        )
    })
}
