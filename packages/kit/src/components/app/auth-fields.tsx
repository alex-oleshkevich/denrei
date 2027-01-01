import { type ComponentProps, type ReactNode, useId } from "react"
import { cn } from "../../lib/utils"
import { Input } from "../ui/input"

export type TextFieldProps = Omit<ComponentProps<"input">, "id"> & {
    label: ReactNode
    hint?: ReactNode
    error?: ReactNode
    prefix?: ReactNode
}

export type FieldNoteProps = {
    id: string
    hint?: ReactNode
    error?: ReactNode
}

/** A field's error, or else its hint, announced when it changes. */
export function FieldNote({ id, hint, error }: FieldNoteProps) {
    const note = error ?? hint
    if (!note) return null
    return (
        <p
            id={id}
            aria-live="polite"
            className={cn("flex items-center gap-1 text-meta", error ? "text-error" : "text-fg-tertiary")}
        >
            {note}
        </p>
    )
}

export function TextField({ label, hint, error, prefix, ...props }: TextFieldProps) {
    const id = useId()
    const noteId = `${id}-note`
    const note = error ?? hint
    return (
        <div className="flex flex-col gap-1.5">
            <label htmlFor={id} className="font-medium text-fg-secondary text-meta">
                {label}
            </label>
            {prefix ? (
                <div
                    className={cn(
                        "flex h-control items-center max-md:h-touch rounded-lg border border-line-secondary bg-panel text-ui transition-colors duration-150 focus-within:border-brand focus-within:ring-2 focus-within:ring-focus hover:border-fg-quaternary hover:duration-0",
                        error && "border-error",
                    )}
                >
                    <span className="select-none pl-2.5 text-fg-tertiary">{prefix}</span>
                    <input
                        id={id}
                        aria-invalid={error ? true : undefined}
                        aria-describedby={note ? noteId : undefined}
                        className="h-full w-0 min-w-0 flex-1 bg-transparent pr-2.5 text-fg-primary max-md:text-base outline-none placeholder:text-fg-tertiary"
                        {...props}
                    />
                </div>
            ) : (
                <Input
                    id={id}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={note ? noteId : undefined}
                    {...props}
                />
            )}
            <FieldNote id={noteId} hint={hint} error={error} />
        </div>
    )
}
