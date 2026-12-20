import { CircleAlert, CircleCheck, LoaderCircle, Mail } from "lucide-react"
import type { ReactNode } from "react"
import { SettingsBox } from "./settings/layout"

export type ConnectFlowProps = {
    state: "pending" | "choose" | "success" | "error" | "request-sent"
    title: string
    description?: string
    children?: ReactNode
    actions?: ReactNode
}

export function ConnectFlow({ state, title, description, children, actions }: ConnectFlowProps) {
    const icon = {
        pending: <LoaderCircle aria-hidden className="text-primary motion-safe:animate-spin" />,
        choose: null,
        success: <CircleCheck aria-hidden className="text-status-completed" />,
        error: <CircleAlert aria-hidden className="text-error" />,
        "request-sent": <Mail aria-hidden className="text-primary" />,
    }[state]

    return (
        <SettingsBox>
            <div className="flex flex-col gap-4 p-4">
                <div role={state === "error" ? "alert" : state === "choose" ? undefined : "status"}>
                    <h1 className="flex items-start gap-2 wrap-anywhere font-medium text-fg-primary text-heading [&_svg]:size-5 [&_svg]:shrink-0">
                        {icon}
                        <span className="min-w-0">{title}</span>
                    </h1>
                    {description && <p className="mt-1 wrap-anywhere text-fg-secondary text-ui">{description}</p>}
                </div>
                {children}
            </div>
            {actions && <div className="flex flex-wrap justify-end gap-2 p-4">{actions}</div>}
        </SettingsBox>
    )
}
