import { Radio } from "@base-ui/react/radio"
import { RadioGroup } from "@base-ui/react/radio-group"
import { Check } from "lucide-react"
import { memo } from "react"
import { cn } from "../../lib/utils"
import { HUES, type Hue, hueSolidClass } from "./initial-mark"

export type HuePickerProps = {
    value: Hue
    onChange: (hue: Hue) => void
}

export const HuePicker = memo(function HuePicker({ value, onChange }: HuePickerProps) {
    return (
        <RadioGroup
            value={value}
            onValueChange={(hue) => onChange(hue as Hue)}
            aria-label="Color"
            className="flex flex-wrap items-center gap-1.5"
        >
            {HUES.map((hue) => (
                <Radio.Root
                    key={hue}
                    value={hue}
                    aria-label={hue}
                    title={hue}
                    className={cn(
                        "grid size-6 place-items-center rounded-full outline-none ring-offset-2 ring-offset-panel focus-visible:ring-2 focus-visible:ring-focus data-checked:ring-2 data-checked:ring-fg-primary",
                        hueSolidClass[hue],
                    )}
                >
                    <Radio.Indicator className="grid place-items-center text-on-solid">
                        <Check aria-hidden className="size-3" />
                    </Radio.Indicator>
                </Radio.Root>
            ))}
        </RadioGroup>
    )
})
