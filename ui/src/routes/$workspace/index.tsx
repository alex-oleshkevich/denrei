import { EmptyState } from "@denrei/kit/components/app/chrome"
import { createFileRoute } from "@tanstack/react-router"
import { House } from "lucide-react"
import { ShellHeader } from "@/layouts/PanelLayout"

export const Route = createFileRoute("/$workspace/")({ component: HomeRoute })

function HomeRoute() {
    const { workspace } = Route.useRouteContext()
    return (
        <>
            <ShellHeader crumbs={[{ label: workspace.name }]} />
            <EmptyState
                icon={<House />}
                title="Nothing here yet"
                description="Your issues, projects and views will live here."
            />
        </>
    )
}
