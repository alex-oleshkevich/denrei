import { Radio } from "@base-ui/react/radio"
import { RadioGroup } from "@base-ui/react/radio-group"
import type { ReactNode } from "react"

export type RadioListProps<T extends string> = {
    label: string
    value: T
    options: readonly { value: T; label: ReactNode; description?: ReactNode }[]
    onChange: (value: T) => void
}

export function RadioList<T extends string>({ label, value, options, onChange }: RadioListProps<T>) {
    return (
        <RadioGroup
            aria-label={label}
            className="flex flex-col gap-2"
            value={value}
            onValueChange={(next) => onChange(next as T)}
        >
            {options.map((option) => (
                <Radio.Root
                    key={option.value}
                    value={option.value}
                    className="press-row flex min-h-11 items-center gap-2.5 rounded-card border border-line-secondary px-3 py-2 text-left text-fg-primary text-ui outline-none hover:bg-band focus-visible:ring-2 focus-visible:ring-focus data-checked:border-brand data-checked:bg-band"
                >
                    <span
                        aria-hidden
                        className="grid size-4 shrink-0 place-items-center rounded-full border border-fg-secondary"
                    >
                        <Radio.Indicator className="size-2 rounded-full bg-brand" />
                    </span>
                    <span className="wrap-anywhere flex min-w-0 flex-col">
                        {option.label}
                        {option.description && <span className="text-fg-tertiary text-meta">{option.description}</span>}
                    </span>
                </Radio.Root>
            ))}
        </RadioGroup>
    )
}
