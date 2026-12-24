import { EmptyState } from "@denrei/kit/components/app/chrome"
import { buttonVariants } from "@denrei/kit/components/ui/button"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { createFileRoute, Link } from "@tanstack/react-router"
import { House } from "lucide-react"
import { ShellHeader } from "@/layouts/PanelLayout"

export const Route = createFileRoute("/$workspace/")({ staticData: { title: "Home" }, component: HomeRoute })

function HomeRoute() {
    const { workspace } = Route.useRouteContext()
    const isMobile = useIsMobile()
    return (
        <>
            <ShellHeader crumbs={[{ label: workspace.name }]} />
            <EmptyState
                icon={<House />}
                title="Home has no content yet"
                description={
                    isMobile
                        ? "Open a project to see its issues, epics and pages."
                        : "Open a project in the sidebar to see its issues, epics and pages."
                }
                action={
                    isMobile && (
                        <Link to="/$workspace/more" params={{ workspace: workspace.slug }} className={buttonVariants()}>
                            Open a project
                        </Link>
                    )
                }
            />
        </>
    )
}
