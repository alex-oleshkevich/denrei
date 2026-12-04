import { Input as InputPrimitive } from "@base-ui/react/input"
import type * as React from "react"
import { cn } from "@/lib/utils"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
    return (
        <InputPrimitive
            type={type}
            data-slot="input"
            className={cn(
                "h-control w-full min-w-0 rounded-lg border border-line-secondary bg-panel px-2.5 text-fg-primary text-ui outline-none transition-colors duration-150 file:inline-flex file:h-6 file:border-0 file:bg-transparent file:font-medium file:text-fg-primary file:text-ui placeholder:text-fg-quaternary hover:border-fg-quaternary hover:duration-0 focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-focus disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-band aria-invalid:border-error",
                className,
            )}
            {...props}
        />
    )
}

export { Input }
