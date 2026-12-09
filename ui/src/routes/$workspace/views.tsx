import { EmptyState } from "@denrei/kit/components/app/chrome"
import { createFileRoute } from "@tanstack/react-router"
import { LayoutGrid } from "lucide-react"
import { ShellHeader } from "@/layouts/PanelLayout"

export const Route = createFileRoute("/$workspace/views")({
    component: () => (
        <>
            <ShellHeader crumbs={[{ label: "Views" }]} />
            <EmptyState
                icon={<LayoutGrid />}
                title="Nothing here yet"
                description="Saved filters over your issues will show up here."
            />
        </>
    ),
})
