import { EmptyState, ViewHeader } from "@denrei/kit/components/app/chrome"
import { createFileRoute } from "@tanstack/react-router"
import { House } from "lucide-react"
import { PanelLayout } from "@/layouts/PanelLayout"

export const Route = createFileRoute("/$workspace/")({ component: HomeRoute })

function HomeRoute() {
    const { workspace } = Route.useRouteContext()
    return (
        <PanelLayout header={<ViewHeader title={workspace.name} />}>
            <EmptyState
                icon={<House />}
                title="Nothing here yet"
                description="Your issues, projects and views will live here."
            />
        </PanelLayout>
    )
}
