import { type ComponentProps, type ReactNode, useId } from "react"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

export type TextFieldProps = Omit<ComponentProps<"input">, "id"> & {
    label: ReactNode
    /** Muted line under the input; replaced by `error` when set. */
    hint?: ReactNode
    error?: ReactNode
    /** Fixed text before the input, e.g. `denrei.app/`. */
    prefix?: ReactNode
}

/** Label + input + hint/error, wired with ids for assistive tech. */
export function TextField({ label, hint, error, prefix, className, ...props }: TextFieldProps) {
    const id = useId()
    const noteId = `${id}-note`
    const note = error ?? hint
    return (
        <div className={cn("flex flex-col gap-1.5", className)}>
            <label htmlFor={id} className="font-medium text-fg-secondary text-meta">
                {label}
            </label>
            {prefix ? (
                <div
                    className={cn(
                        "flex h-control items-center rounded-lg border border-line-secondary bg-panel text-ui transition-colors duration-150 focus-within:border-brand focus-within:ring-2 focus-within:ring-focus hover:border-fg-quaternary hover:duration-0",
                        error && "border-error",
                    )}
                >
                    <span className="select-none pl-2.5 text-fg-tertiary">{prefix}</span>
                    <input
                        id={id}
                        aria-invalid={error ? true : undefined}
                        aria-describedby={note ? noteId : undefined}
                        className="h-full min-w-0 flex-1 bg-transparent pr-2.5 text-fg-primary outline-none placeholder:text-fg-quaternary"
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
            {note && (
                <p
                    id={noteId}
                    aria-live="polite"
                    className={cn("flex items-center gap-1 text-meta", error ? "text-error" : "text-fg-tertiary")}
                >
                    {note}
                </p>
            )}
        </div>
    )
}
