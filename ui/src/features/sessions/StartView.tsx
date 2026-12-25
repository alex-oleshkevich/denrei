import type { ReactNode } from "react"

export type StartViewProps = { title: string; description?: string; children: ReactNode }

export function StartView({ title, description, children }: StartViewProps) {
    return (
        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-4 px-4 pb-16">
            <div className="flex flex-col gap-1.5">
                <h2 className="font-medium text-fg-primary text-heading">{title}</h2>
                {description && <p className="text-fg-tertiary text-ui">{description}</p>}
            </div>
            {children}
        </div>
    )
}
