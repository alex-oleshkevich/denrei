import { EmptyState } from "@denrei/kit/components/app/chrome"
import { createFileRoute } from "@tanstack/react-router"
import { House } from "lucide-react"
import { ShellHeader } from "@/layouts/PanelLayout"

export const Route = createFileRoute("/$workspace/")({ staticData: { title: "Home" }, component: HomeRoute })

function HomeRoute() {
    const { workspace } = Route.useRouteContext()
    return (
        <>
            <ShellHeader crumbs={[{ label: workspace.name }]} />
            <EmptyState
                icon={<House />}
                title="Home has no content yet"
                description="Open a project in the sidebar to see its issues, epics and pages."
            />
        </>
    )
}
