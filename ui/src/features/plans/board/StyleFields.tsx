import { Button } from "@denrei/kit/components/ui/button"
import {
    AlignCenter,
    AlignLeft,
    AlignRight,
    ArrowRight,
    ArrowRightLeft,
    Bold,
    CornerDownRight,
    Minus,
    MoveUpRight,
    Spline,
} from "lucide-react"
import type { ReactNode } from "react"
import { type BoardShape, boardToolTitles } from "@/commands/plan-board-commands"
import type { BoardBody } from "./board-data"
import { SHAPES } from "./board-edits"
import { ToolIcon } from "./tool-icons"

type Choice<Value extends string> = { value: Value; label: string; icon?: ReactNode }

type ChoiceRowProps<Value extends string> = {
    label: string
    choices: readonly Choice<Value>[]
    value: Value | undefined
    onChange: (value: Value) => void
}

function ChoiceRow<Value extends string>({ label, choices, value, onChange }: ChoiceRowProps<Value>) {
    return (
        <fieldset aria-label={label} className="flex flex-wrap gap-controls-1">
            {choices.map((choice) => (
                <Button
                    key={choice.value}
                    variant="toggle"
                    size={choice.icon ? "icon" : "default"}
                    aria-label={choice.icon ? choice.label : undefined}
                    title={choice.icon ? choice.label : undefined}
                    aria-pressed={choice.value === value}
                    onClick={() => onChange(choice.value)}
                    className="font-normal"
                >
                    {choice.icon ?? choice.label}
                </Button>
            ))}
        </fieldset>
    )
}

export type StyleFieldProps = { value: BoardBody; onChange: (change: BoardBody) => void }

export function TextStyleField({ value, onChange }: StyleFieldProps) {
    return (
        <div className="flex flex-col gap-2">
            <ChoiceRow
                label="Size"
                value={value.size ?? "medium"}
                onChange={(size) => onChange({ size })}
                choices={[
                    { value: "small", label: "Small" },
                    { value: "medium", label: "Medium" },
                    { value: "large", label: "Large" },
                    { value: "title", label: "Title" },
                    { value: "display", label: "Large title" },
                ]}
            />
            <div className="flex gap-3">
                <ChoiceRow
                    label="Alignment"
                    value={value.align}
                    onChange={(align) => onChange({ align })}
                    choices={[
                        { value: "left", label: "Left", icon: <AlignLeft /> },
                        { value: "center", label: "Center", icon: <AlignCenter /> },
                        { value: "right", label: "Right", icon: <AlignRight /> },
                    ]}
                />
                <Button
                    variant="toggle"
                    size="icon"
                    aria-label="Bold"
                    title="Bold"
                    aria-pressed={value.is_bold === true}
                    onClick={() => onChange({ is_bold: !value.is_bold })}
                >
                    <Bold />
                </Button>
            </div>
        </div>
    )
}

export function ArrowStyleField({ value, onChange }: StyleFieldProps) {
    return (
        <div className="flex gap-3">
            <ChoiceRow
                label="Line"
                value={value.line ?? "elbow"}
                onChange={(line) => onChange({ line })}
                choices={[
                    { value: "straight", label: "Straight", icon: <MoveUpRight /> },
                    { value: "elbow", label: "With corners", icon: <CornerDownRight /> },
                    { value: "curved", label: "Curved", icon: <Spline /> },
                ]}
            />
            <ChoiceRow
                label="Heads"
                value={value.heads ?? "end"}
                onChange={(heads) => onChange({ heads })}
                choices={[
                    { value: "none", label: "No head", icon: <Minus /> },
                    { value: "end", label: "Head at the end", icon: <ArrowRight /> },
                    { value: "both", label: "Heads at both ends", icon: <ArrowRightLeft /> },
                ]}
            />
        </div>
    )
}

export type ShapeFieldProps = { value: BoardShape | undefined; onChange: (shape: BoardShape) => void }

export function ShapeField({ value, onChange }: ShapeFieldProps) {
    return (
        <div className="w-36">
            <ChoiceRow
                label="Shape"
                value={value}
                onChange={onChange}
                choices={SHAPES.map((shape) => ({
                    value: shape,
                    label: boardToolTitles[shape],
                    icon: <ToolIcon tool={shape} />,
                }))}
            />
        </div>
    )
}
