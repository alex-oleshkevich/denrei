import type { BreadcrumbItem } from "@denrei/kit/components/app/chrome"
import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { ShellHeader } from "@/layouts/PanelLayout"
import { type SessionStopProps, useSessionActions } from "./SessionStop"

export type SessionHeaderProps = SessionStopProps & { crumb: BreadcrumbItem; extraActions?: ReactNode }

export const sessionsCrumb = (workspace: string) => ({
    label: "Sessions",
    render: <Link to="/$workspace/sessions" params={{ workspace }} />,
})

export function SessionHeader({ crumb, extraActions, ...actions }: SessionHeaderProps) {
    const { stopButton, phoneMenu } = useSessionActions(actions)

    return (
        <ShellHeader
            crumbs={[crumb, { label: actions.session.title }]}
            phoneTitle={actions.session.title}
            actions={
                <>
                    {extraActions}
                    {phoneMenu}
                </>
            }
            wideActions={stopButton}
        />
    )
}
