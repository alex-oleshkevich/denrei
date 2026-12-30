import type { BreadcrumbItem } from "@denrei/kit/components/app/chrome"
import { Link } from "@tanstack/react-router"
import { ShellHeader } from "@/layouts/PanelLayout"
import { type SessionStopProps, useSessionActions } from "./SessionStop"

export type SessionHeaderProps = SessionStopProps & { crumb: BreadcrumbItem }

export const sessionsCrumb = (workspace: string) => ({
    label: "Sessions",
    render: <Link to="/$workspace/sessions" params={{ workspace }} />,
})

export function SessionHeader({ crumb, ...actions }: SessionHeaderProps) {
    const { stopButton, phoneMenu } = useSessionActions(actions)

    return (
        <ShellHeader
            crumbs={[crumb, { label: actions.session.title }]}
            phoneTitle={actions.session.title}
            actions={phoneMenu}
            wideActions={stopButton}
        />
    )
}
