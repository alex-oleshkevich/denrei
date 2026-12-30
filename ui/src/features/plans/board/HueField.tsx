import { HuePicker } from "@denrei/kit/components/app/hue-picker"
import type { Hue } from "@denrei/kit/components/app/initial-mark"
import { Button } from "@denrei/kit/components/ui/button"

export type HueFieldProps = {
    value: Hue | undefined
    onChange: (hue: Hue | undefined) => void
    /** The item can do without a color. A sticky note cannot. */
    isOptional: boolean
}

export function HueField({ value, onChange, isOptional }: HueFieldProps) {
    return (
        <div className="flex flex-col items-start gap-2">
            <HuePicker value={value} onChange={onChange} />
            {isOptional && (
                <Button variant="ghost" size="sm" disabled={value === undefined} onClick={() => onChange(undefined)}>
                    No color
                </Button>
            )}
        </div>
    )
}
