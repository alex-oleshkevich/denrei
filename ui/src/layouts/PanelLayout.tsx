import { Breadcrumb, type BreadcrumbItem, ViewHeader } from "@denrei/kit/components/app/chrome"
import { createContext, type ReactNode, useContext, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { SidebarToggle } from "./shell-drawer"

type PanelSlots = { header: HTMLElement | null; toolbar: HTMLElement | null }

const PanelSlotsContext = createContext<PanelSlots | undefined>(undefined)

type PanelLayoutProps = { children: ReactNode }

export function PanelLayout({ children }: PanelLayoutProps) {
    const [header, setHeader] = useState<HTMLElement | null>(null)
    const [toolbar, setToolbar] = useState<HTMLElement | null>(null)
    const slots = useMemo(() => ({ header, toolbar }), [header, toolbar])

    return (
        <PanelSlotsContext value={slots}>
            <div className="@container/panel flex min-h-0 flex-1 flex-col">
                <div className="flex shrink-0 items-center border-line-secondary has-[header]:border-b">
                    <SidebarToggle className="ml-2 shrink-0" />
                    <div ref={setHeader} className="min-w-0 flex-1" />
                </div>
                <div ref={setToolbar} className="contents" />
                <div className="flex min-h-0 flex-1">
                    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">{children}</div>
                </div>
            </div>
        </PanelSlotsContext>
    )
}

export type ShellHeaderProps = {
    crumbs: readonly BreadcrumbItem[]
    menu?: ReactNode
    actions?: ReactNode
    toolbar?: ReactNode
}

export function ShellHeader({ crumbs, menu, actions, toolbar }: ShellHeaderProps) {
    const slots = useContext(PanelSlotsContext)
    if (!slots) throw new Error("ShellHeader must be used within a PanelLayout")

    const title = (
        <>
            <Breadcrumb items={crumbs} />
            {menu}
        </>
    )

    return (
        <>
            {slots.header && createPortal(<ViewHeader title={title} actions={actions} />, slots.header)}
            {toolbar && slots.toolbar && createPortal(toolbar, slots.toolbar)}
        </>
    )
}
