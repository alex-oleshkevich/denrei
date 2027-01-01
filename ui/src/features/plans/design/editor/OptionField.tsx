import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Switch } from "@denrei/kit/components/ui/switch"
import { cn } from "@denrei/kit/lib/utils"
import { type ReactNode, useId, useState } from "react"
import { isKnownValue, optionValue } from "../catalog/catalog"
import type { CatalogOption, ChoiceOption } from "../catalog/catalog-types"
import { ICONS, NamedIcon } from "../catalog/icons"
import type { PartValue } from "../design-types"

export const TEXT_MAX_LENGTH = 2000
const LONG_ROWS = 3
const NO_ICON = "none"

const fieldClass =
    "w-full min-w-0 rounded-md bg-settings-control px-2 text-fg-primary text-ui outline-none transition-colors duration-150 hover:bg-settings-control-hover hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus"

const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1).replaceAll("-", " ")

export type DraftFieldProps = {
    label: string
    value: string
    onSave: (value: string) => void
    isLong?: boolean
    hint?: string
    maxLength?: number
    /** An empty text puts the old one back. */
    isRequired?: boolean
    isLabelHidden?: boolean
    inputMode?: "numeric"
}

/** Keeps what a person types to itself, and saves it on Enter or when they leave. */
export function DraftField({
    label,
    value,
    onSave,
    isLong,
    hint,
    maxLength = TEXT_MAX_LENGTH,
    isRequired,
    isLabelHidden,
    inputMode,
}: DraftFieldProps) {
    const id = useId()
    const [draft, setDraft] = useState<string>()

    const save = () => {
        if (draft !== undefined && draft !== value && !(isRequired && !draft.trim())) onSave(draft)
        setDraft(undefined)
    }
    const shared = {
        id,
        value: draft ?? value,
        maxLength,
        inputMode,
        "aria-describedby": hint ? `${id}-hint` : undefined,
        onBlur: save,
    }

    return (
        <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={id} className={cn("text-fg-tertiary text-meta", isLabelHidden && "sr-only")}>
                {label}
            </label>
            {isLong ? (
                <textarea
                    {...shared}
                    rows={LONG_ROWS}
                    onChange={(event) => setDraft(event.target.value)}
                    className={cn(fieldClass, "field-sizing-content max-h-48 resize-none py-1.5")}
                />
            ) : (
                <input
                    {...shared}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.nativeEvent.isComposing) return
                        if (event.key === "Enter") save()
                        if (event.key === "Escape") setDraft(undefined)
                    }}
                    className={cn(fieldClass, "h-control max-md:h-touch")}
                />
            )}
            {hint && (
                <p id={`${id}-hint`} className="text-fg-tertiary text-meta">
                    {hint}
                </p>
            )}
        </div>
    )
}

export type OptionRowProps = { label: string; children: ReactNode }

export function OptionRow({ label, children }: OptionRowProps) {
    return (
        <div className="flex min-h-control min-w-0 items-center gap-2">
            <span className="w-18 shrink-0 text-fg-tertiary text-meta">{label}</span>
            <div className="flex min-w-0 flex-1 items-center gap-controls-1.5">{children}</div>
        </div>
    )
}

export type IconChoice<Value extends string> = { value: Value; label: string; icon: ReactNode }

export type IconChoicesProps<Value extends string> = {
    label: string
    value: Value
    choices: readonly IconChoice<Value>[]
    onChange: (value: Value) => void
}

export function IconChoices<Value extends string>({ label, value, choices, onChange }: IconChoicesProps<Value>) {
    return (
        <fieldset aria-label={label} className="flex rounded-md bg-settings-control p-0.5 gap-controls-0">
            {choices.map((choice) => (
                <button
                    key={choice.value}
                    type="button"
                    aria-label={choice.label}
                    aria-pressed={choice.value === value}
                    title={choice.label}
                    onClick={() => choice.value !== value && onChange(choice.value)}
                    className={cn(
                        "press-shrink grid h-6 w-7 place-items-center rounded-[5px] text-fg-tertiary outline-none hover:text-fg-primary focus-visible:ring-2 focus-visible:ring-focus max-md:h-8 max-md:w-control [&_svg]:size-3.5",
                        choice.value === value && "bg-panel text-fg-primary shadow-medium",
                    )}
                >
                    {choice.icon}
                </button>
            ))}
        </fieldset>
    )
}

const choiceLabel = ({ names }: ChoiceOption, value: string) => names?.[value] ?? sentence(value)

const iconOptions = [
    { value: NO_ICON, label: "None" },
    ...Object.keys(ICONS).map((name) => ({ value: name, label: sentence(name), icon: <NamedIcon name={name} /> })),
]

export type OptionFieldProps = {
    option: CatalogOption
    value: PartValue | undefined
    /** For a choice that is easier to see than to read. */
    icons?: readonly IconChoice<string>[]
    onChange: (value: PartValue) => void
}

/** One option of a part, with the control that fits its kind. */
export function OptionField({ option, value: stored, icons, onChange }: OptionFieldProps) {
    const value = optionValue(option, stored)
    const isUnknown = stored !== undefined && !isKnownValue(option, stored)

    return (
        <div className="flex flex-col gap-1">
            <OptionControl option={option} value={value} icons={icons} onChange={onChange} />
            {isUnknown && (
                <p className="text-fg-tertiary text-meta">
                    “{String(stored)}” is not a value of {option.label.toLowerCase()}. The screen shows the default.
                </p>
            )}
        </div>
    )
}

type OptionControlProps = Omit<OptionFieldProps, "value"> & { value: PartValue }

function OptionControl({ option, value, icons, onChange }: OptionControlProps) {
    const { label } = option
    if (option.kind === "text")
        return <DraftField label={label} value={String(value)} isLong={option.isLong} onSave={onChange} />

    if (option.kind === "list")
        return (
            <DraftField
                label={label}
                value={(value as string[]).join("\n")}
                isLong
                hint={option.hint ?? "One on each line."}
                onSave={(text) => onChange(text.split("\n").filter((line) => line.trim() !== ""))}
            />
        )

    if (option.kind === "flag")
        return (
            <OptionRow label={label}>
                <Switch size="sm" aria-label={label} checked={value === true} onCheckedChange={onChange} />
            </OptionRow>
        )

    if (option.kind === "number")
        return (
            <OptionRow label={label}>
                <NumberField label={label} value={Number(value)} min={0} max={option.max} onSave={onChange} />
            </OptionRow>
        )

    if (option.kind === "icon")
        return (
            <OptionRow label={label}>
                {value !== "" && (
                    <span className="grid size-4 shrink-0 place-items-center text-fg-secondary [&_svg]:size-3.5">
                        <NamedIcon name={String(value)} />
                    </span>
                )}
                <OptionSelect
                    label={label}
                    value={String(value) || NO_ICON}
                    options={iconOptions}
                    onChange={(next) => onChange(next === NO_ICON ? "" : next)}
                    className="flex-1"
                />
            </OptionRow>
        )

    return (
        <OptionRow label={label}>
            {icons ? (
                <IconChoices label={label} value={String(value)} choices={icons} onChange={onChange} />
            ) : (
                <OptionSelect
                    label={label}
                    value={String(value)}
                    options={option.values.map((name) => ({ value: name, label: choiceLabel(option, name) }))}
                    onChange={onChange}
                    className="flex-1"
                />
            )}
        </OptionRow>
    )
}

export type NumberFieldProps = {
    label: string
    value: number
    min: number
    max: number
    onSave: (value: number) => void
}

export function NumberField({ label, value, min, max, onSave }: NumberFieldProps) {
    return (
        <DraftField
            label={label}
            isLabelHidden
            inputMode="numeric"
            value={String(value)}
            onSave={(text) => {
                const next = Number.parseInt(text, 10)
                if (!Number.isNaN(next)) onSave(Math.min(max, Math.max(min, next)))
            }}
        />
    )
}
