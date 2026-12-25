import { KeyboardInset } from "@denrei/kit/components/ui/mobile-sheet"
import { cn } from "@denrei/kit/lib/utils"
import type { ReactNode } from "react"

export type StartViewProps = { title: string; description?: string; isDockedOnPhone?: boolean; children: ReactNode }

export function StartView({ title, description, isDockedOnPhone, children }: StartViewProps) {
    return (
        <KeyboardInset>
            <div
                className={cn(
                    "mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-4 px-4 pb-16",
                    isDockedOnPhone && "max-md:mb-(--keyboard-inset) max-md:justify-end max-md:pb-safe-keyboard",
                )}
            >
                <div className="flex flex-col gap-1.5">
                    <h2 className="font-medium text-fg-primary text-heading">{title}</h2>
                    {description && <p className="text-fg-tertiary text-ui">{description}</p>}
                </div>
                {children}
            </div>
        </KeyboardInset>
    )
}
