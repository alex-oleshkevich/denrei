// Controls that live inside settings rows and dialogs: commit-on-blur input and compact checkbox.
import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox"
import { Check } from "lucide-react"
import { memo, type ReactNode, type Ref, useState } from "react"
import { cn } from "../../../lib/utils"

const hover = "transition-colors duration-150 hover:duration-0"

/** The text-input look for fields that render their own element (a textarea). */
export const inputClass =
    "h-control w-full min-w-0 max-md:h-touch rounded-lg border border-line-secondary bg-panel px-2.5 text-fg-primary text-ui outline-none max-md:text-base transition-colors duration-150 placeholder:text-fg-tertiary hover:border-fg-quaternary hover:duration-0 focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-focus disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-band aria-invalid:border-error"

export type CommitInputProps = {
    value: string
    onCommit: (value: string) => void
    /** Accessible name. */
    label: string
    prefix?: string
    placeholder?: string
    className?: string
    /** Returns an error message for invalid drafts (not committed). */
    validate?: (value: string) => string | undefined
}

/** Text field that commits on blur / Enter and reverts on Escape. */
export function CommitInput({ value, onCommit, label, prefix, placeholder, className, validate }: CommitInputProps) {
    const [draft, setDraft] = useState<string | undefined>(undefined)
    const shown = draft ?? value
    const error = draft !== undefined ? validate?.(draft) : undefined
    const commit = () => {
        if (draft === undefined) return
        const next = draft.trim()
        if (!error && next && next !== value) onCommit(next)
        setDraft(undefined)
    }
    return (
        <span className={cn("flex w-[220px] flex-col gap-1", className)}>
            <span
                className={cn(
                    "flex h-control items-center max-md:h-touch rounded-lg border border-line-secondary bg-panel text-ui focus-within:border-transparent focus-within:ring-2 focus-within:ring-focus",
                    error && "border-error focus-within:ring-error",
                )}
            >
                {prefix && <span className="shrink-0 pl-2 text-fg-tertiary">{prefix}</span>}
                <input
                    value={shown}
                    aria-label={label}
                    aria-invalid={Boolean(error)}
                    placeholder={placeholder}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={commit}
                    onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur()
                        if (e.key === "Escape") {
                            setDraft(undefined)
                            e.currentTarget.blur()
                        }
                    }}
                    className={cn(
                        "h-full min-w-0 flex-1 bg-transparent pr-2 text-fg-primary outline-none",
                        !prefix && "pl-2",
                    )}
                />
            </span>
            {error && <span className="text-error text-meta">{error}</span>}
        </span>
    )
}

export type CheckboxProps = {
    checked: boolean
    onChange: (checked: boolean) => void
    /** Accessible name. */
    label: string
    disabled?: boolean
    className?: string
    ref?: Ref<HTMLElement>
}

/** Compact checkbox (14px box, check glyph); `label` is its accessible name. */
export const Checkbox = memo(function Checkbox({ checked, onChange, label, disabled, className, ref }: CheckboxProps) {
    return (
        <CheckboxPrimitive.Root
            ref={ref}
            checked={checked}
            onCheckedChange={onChange}
            aria-label={label}
            disabled={disabled}
            className={cn(
                "press-shrink grid size-3.5 shrink-0 place-items-center rounded-sm border border-fg-quaternary bg-panel text-brand-foreground outline-none hover:border-fg-quaternary focus-visible:ring-2 focus-visible:ring-focus data-checked:border-transparent data-disabled:border-line-primary data-checked:bg-brand data-disabled:bg-band",
                hover,
                className,
            )}
        >
            <CheckboxPrimitive.Indicator>
                <Check aria-hidden className="size-2.5" strokeWidth={3} />
            </CheckboxPrimitive.Indicator>
        </CheckboxPrimitive.Root>
    )
})

export type FieldProps = {
    label: ReactNode
    hint?: ReactNode
    /** Renders a fieldset for fields that hold several controls. */
    group?: boolean
    children: ReactNode
}

/** Labelled form field. Wraps a single input in a `<label>`; `group` renders a fieldset. */
export function Field({ label, hint, group, children }: FieldProps) {
    const hintLine = hint && <span className="text-fg-tertiary text-meta">{hint}</span>
    if (group) {
        return (
            <fieldset className="min-w-0">
                <legend className="pb-1.5 font-medium text-fg-secondary text-meta">{label}</legend>
                <div className="flex flex-col gap-1.5">
                    {children}
                    {hintLine}
                </div>
            </fieldset>
        )
    }
    return (
        // biome-ignore lint/a11y/noLabelWithoutControl: the control is passed as children
        <label className="flex min-w-0 flex-col gap-1.5">
            <span className="font-medium text-fg-secondary text-meta">{label}</span>
            {children}
            {hintLine}
        </label>
    )
}
