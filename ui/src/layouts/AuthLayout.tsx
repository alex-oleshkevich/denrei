import { Card, CardContent } from "@denrei/kit/components/ui/card"
import type { ReactNode } from "react"
import logo from "@/assets/logo.svg"

type AuthLayoutProps = {
    title: string
    description?: string
    children: ReactNode
    footer?: ReactNode
}

export function AuthLayout({ title, description, children, footer }: AuthLayoutProps) {
    return (
        <main className="grid min-h-svh place-items-center bg-frame px-4 py-12">
            <div className="flex w-full max-w-[360px] flex-col items-center">
                <img src={logo} alt="" className="size-16 [image-rendering:pixelated]" />
                <h1 className="mt-5 wrap-anywhere text-center font-medium text-fg-primary text-subtitle">{title}</h1>
                {description && (
                    <p className="mt-1.5 wrap-anywhere text-center text-fg-tertiary text-ui">{description}</p>
                )}
                <Card className="mt-6 w-full rounded-card border border-line-primary bg-panel shadow-card ring-0">
                    <CardContent className="flex flex-col gap-card-gap">{children}</CardContent>
                </Card>
                {footer && <div className="mt-4 text-center text-fg-tertiary text-meta">{footer}</div>}
            </div>
        </main>
    )
}
