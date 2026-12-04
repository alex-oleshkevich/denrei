import type { ReactNode } from "react"
import { Card, CardContent } from "@/components/ui/card"

type AuthLayoutProps = {
    title: string
    description?: string
    children: ReactNode
    footer?: ReactNode
}

/** Pages outside the workspace (sign-in, sign-up, password reset, naming the workspace): one centered narrow card. */
export function AuthLayout({ title, description, children, footer }: AuthLayoutProps) {
    return (
        <div className="grid min-h-svh place-items-center bg-frame px-4 py-12">
            <div className="flex w-full max-w-[360px] flex-col items-center">
                <span
                    aria-hidden="true"
                    className="grid size-10 place-items-center rounded-card bg-brand font-bold text-brand-foreground text-subtitle shadow-card"
                >
                    D
                </span>
                <h1 className="mt-5 text-center font-medium text-fg-primary text-subtitle">{title}</h1>
                {description && <p className="mt-1.5 text-center text-fg-tertiary text-ui">{description}</p>}
                <Card className="mt-6 w-full rounded-card border border-line-primary bg-panel shadow-card ring-0">
                    <CardContent className="flex flex-col gap-card-gap">{children}</CardContent>
                </Card>
                {footer && <div className="mt-4 text-center text-fg-tertiary text-meta">{footer}</div>}
            </div>
        </div>
    )
}
