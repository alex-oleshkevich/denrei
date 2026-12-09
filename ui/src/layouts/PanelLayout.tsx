import type { ReactNode } from "react"
import { SidebarToggle } from "./shell-drawer"

type PanelLayoutProps = { header: ReactNode; toolbar?: ReactNode; children: ReactNode }

export function PanelLayout({ header, toolbar, children }: PanelLayoutProps) {
    return (
        <div className="@container/panel flex min-h-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center lg:contents">
                <SidebarToggle className="ml-2 shrink-0" />
                <div className="min-w-0 flex-1 lg:contents">{header}</div>
            </div>
            {toolbar}
            <div className="flex min-h-0 flex-1">
                <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">{children}</div>
            </div>
        </div>
    )
}
