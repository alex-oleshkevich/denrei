import { Radio } from "@base-ui/react/radio"
import { RadioGroup } from "@base-ui/react/radio-group"
import { Check } from "lucide-react"
import { memo } from "react"
import { cn } from "../../lib/utils"
import { HUES, type Hue, hueSolidClass } from "./initial-mark"

export type HuePickerProps = {
    value: Hue | undefined
    onChange: (hue: Hue) => void
}

export const HuePicker = memo(function HuePicker({ value, onChange }: HuePickerProps) {
    return (
        <RadioGroup
            value={value ?? null}
            onValueChange={(hue) => onChange(hue as Hue)}
            aria-label="Color"
            className="flex flex-wrap items-center gap-1.5 max-md:-ml-2.5 max-md:gap-0"
        >
            {HUES.map((hue) => (
                <Radio.Root
                    key={hue}
                    value={hue}
                    aria-label={hue}
                    title={hue}
                    className="press-shrink group/swatch grid size-6 place-items-center outline-none max-md:size-touch"
                >
                    <span
                        className={cn(
                            "grid size-6 place-items-center rounded-full ring-offset-2 ring-offset-panel group-focus-visible/swatch:ring-2 group-focus-visible/swatch:ring-focus group-data-checked/swatch:ring-2 group-data-checked/swatch:ring-fg-primary",
                            hueSolidClass[hue],
                        )}
                    >
                        <Radio.Indicator className="grid place-items-center text-on-solid">
                            <Check aria-hidden className="size-3" />
                        </Radio.Indicator>
                    </span>
                </Radio.Root>
            ))}
        </RadioGroup>
    )
})
