import type { ReactNode } from "react"

export type IntegrationHeaderProps = {
    logo: ReactNode
    name: string
    status?: ReactNode
    actions?: ReactNode
}

export function IntegrationHeader({ logo, name, status, actions }: IntegrationHeaderProps) {
    return (
        <header className="mb-6 flex flex-wrap items-center justify-between gap-4 px-4">
            <div className="flex min-w-0 items-center gap-3">
                <span
                    aria-hidden
                    className="grid size-10 shrink-0 place-items-center rounded-card bg-band [&_svg]:size-6"
                >
                    {logo}
                </span>
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                    <h1 className="wrap-anywhere font-medium text-fg-primary text-title">{name}</h1>
                    {status}
                </div>
            </div>
            {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </header>
    )
}
