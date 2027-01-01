import { Breadcrumb, type BreadcrumbItem, TitleHeader, ViewHeader } from "@denrei/kit/components/app/chrome"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { cn } from "@denrei/kit/lib/utils"
import { Link, useCanGoBack, useLocation, useMatches, useRouter } from "@tanstack/react-router"
import { Search } from "lucide-react"
import { cloneElement, createContext, type ReactElement, type ReactNode, useContext, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { CommandButton, type CreateCommandId } from "@/commands"
import { tabOf } from "./mobile-tabs"
import { SidebarToggle } from "./shell-drawer"

declare module "@tanstack/react-router" {
    interface StaticDataRouteOption {
        scrollsInside?: boolean
        createCommand?: CreateCommandId
        hidesBottomNav?: boolean
        backsThroughHistory?: boolean
    }
}

export function useScrollsInside(): boolean {
    return useMatches({ select: (matches) => matches.some((match) => match.staticData.scrollsInside) })
}

type PanelSlots = { header: HTMLElement | null; toolbar: HTMLElement | null }

const PanelSlotsContext = createContext<PanelSlots | undefined>(undefined)

type PanelLayoutProps = {
    /** The page fills the panel and draws no header. */
    isZen?: boolean
    /** A row under the header that stays mounted while the page changes. */
    tabs?: ReactNode
    children: ReactNode
}

export function PanelLayout({ isZen, tabs, children }: PanelLayoutProps) {
    const [header, setHeader] = useState<HTMLElement | null>(null)
    const [toolbar, setToolbar] = useState<HTMLElement | null>(null)
    const slots = useMemo(() => ({ header, toolbar }), [header, toolbar])
    const scrollsInside = useScrollsInside()
    const hasCreateButton = useMatches({ select: (matches) => matches.at(-1)?.staticData.createCommand !== undefined })

    return (
        <PanelSlotsContext value={slots}>
            <div className="@container/panel flex min-h-0 flex-1 flex-col">
                <div
                    className={cn(
                        "flex shrink-0 items-center border-line-secondary max-md:sticky max-md:top-0 max-md:z-10 max-md:border-b-0! max-md:bg-panel max-md:pt-[env(safe-area-inset-top)]",
                        !tabs && "has-[header]:border-b",
                        isZen && "not-has-[header]:hidden",
                    )}
                >
                    <SidebarToggle className="ml-2 shrink-0" />
                    <div ref={setHeader} className="min-w-0 flex-1" />
                </div>
                {tabs}
                <div ref={setToolbar} className="contents" />
                <div className="flex min-h-0 flex-1">
                    <div
                        className={cn(
                            "flex min-h-0 min-w-0 flex-1 flex-col overflow-auto",
                            !scrollsInside && "max-md:overflow-visible",
                            !scrollsInside && hasCreateButton && "max-md:pb-create-button",
                        )}
                    >
                        {children}
                    </div>
                </div>
            </div>
        </PanelSlotsContext>
    )
}

export const useHasPanel = () => useContext(PanelSlotsContext) !== undefined

export type ShellHeaderProps = {
    crumbs: readonly BreadcrumbItem[]
    phoneTitle?: ReactNode
    menu?: ReactNode
    actions?: ReactNode
    wideActions?: ReactNode
    create?: ReactNode
    toolbar?: ReactNode
}

export function ShellHeader({ crumbs, phoneTitle, menu, actions, wideActions, create, toolbar }: ShellHeaderProps) {
    const slots = useContext(PanelSlotsContext)
    if (!slots) throw new Error("ShellHeader must be used within a PanelLayout")
    const isMobile = useIsMobile()

    const header = isMobile ? (
        <MobileHeader crumbs={crumbs} phoneTitle={phoneTitle} menu={menu} actions={actions} wideActions={wideActions} />
    ) : (
        <ViewHeader
            title={
                <>
                    <Breadcrumb items={crumbs} />
                    {menu}
                </>
            }
            actions={
                (wideActions || create || actions) && (
                    <>
                        {wideActions}
                        {create}
                        {actions}
                    </>
                )
            }
        />
    )

    return (
        <>
            {slots.header && createPortal(header, slots.header)}
            {toolbar && slots.toolbar && createPortal(toolbar, slots.toolbar)}
        </>
    )
}

type MobileHeaderProps = Pick<ShellHeaderProps, "crumbs" | "phoneTitle" | "menu" | "actions" | "wideActions">

type BuildLocationOptions = Parameters<ReturnType<typeof useRouter>["buildLocation"]>[0]

function MobileHeader({ crumbs, phoneTitle, menu, actions, wideActions }: MobileHeaderProps) {
    const router = useRouter()
    const backsThroughHistory = useMatches({ select: (matches) => matches.at(-1)?.staticData.backsThroughHistory })
    const canGoBack = useCanGoBack()
    const pathname = useLocation({ select: (l) => l.pathname })
    const current = crumbs.at(-1)
    const parent = crumbs
        .slice(0, -1)
        .reverse()
        .find((crumb) => {
            const options = (crumb.menu?.render ?? crumb.render)?.props as BuildLocationOptions | undefined
            return options?.to !== undefined && router.buildLocation(options).pathname !== pathname
        })
    const parentLabel = parent?.menu?.label ?? parent?.label
    const [, workspace = "", first] = pathname.split("/")
    const isUnderMore = tabOf(pathname) === "more" && first !== "more"
    const usesHistoryBack = backsThroughHistory && canGoBack
    const crumbLink =
        parent?.menu?.render ??
        parent?.render ??
        (isUnderMore ? <Link to="/$workspace/more" params={{ workspace }} /> : undefined)
    const crumbBack =
        backsThroughHistory && crumbLink
            ? cloneElement(crumbLink as ReactElement<{ replace?: boolean }>, { replace: true })
            : crumbLink
    const crumbBackLabel = typeof parentLabel === "string" ? parentLabel : isUnderMore ? "More" : undefined
    return (
        <TitleHeader
            title={phoneTitle ?? current?.label}
            back={usesHistoryBack ? <button type="button" onClick={() => router.history.back()} /> : crumbBack}
            backLabel={usesHistoryBack ? undefined : crumbBackLabel}
            menu={menu}
            actions={
                <>
                    {wideActions && (
                        <div inert className="sr-only">
                            {wideActions}
                        </div>
                    )}
                    {actions}
                    <CommandButton commandId="open-command-menu" variant="ghost" size="icon">
                        <Search />
                    </CommandButton>
                </>
            }
        />
    )
}
