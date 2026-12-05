import { createFileRoute, Outlet } from "@tanstack/react-router"
import { SidebarToggle } from "@/layouts/shell-drawer"

export const Route = createFileRoute("/$workspace/settings")({
    component: () => (
        <>
            <SidebarToggle className="absolute top-2.5 right-3 z-10" />
            <Outlet />
        </>
    ),
})
