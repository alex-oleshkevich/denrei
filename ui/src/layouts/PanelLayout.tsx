import type { ReactNode } from "react"
import { SidebarToggle } from "./shell-drawer"

type PanelLayoutProps = { header: ReactNode; children: ReactNode }

/**
 * Content of the inset panel: a fixed header, then the body. Below `lg` the header gets a `SidebarToggle` (drawer
 * button). The area under the header is the `@container/panel` every responsive primitive queries. Children that
 * virtualize or scroll on their own render a `min-h-0 flex-1 overflow-auto` element; the body never grows past the
 * panel.
 */
export function PanelLayout({ header, children }: PanelLayoutProps) {
    return (
        <div className="@container/panel flex min-h-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center lg:contents">
                <SidebarToggle className="ml-2 shrink-0" />
                <div className="min-w-0 flex-1 lg:contents">{header}</div>
            </div>
            <div className="flex min-h-0 flex-1">
                <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">{children}</div>
            </div>
        </div>
    )
}
