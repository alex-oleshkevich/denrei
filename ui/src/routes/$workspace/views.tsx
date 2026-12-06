import { EmptyState, ViewHeader } from "@denrei/kit/components/app/chrome"
import { createFileRoute } from "@tanstack/react-router"
import { LayoutGrid } from "lucide-react"
import { PanelLayout } from "@/layouts/PanelLayout"

export const Route = createFileRoute("/$workspace/views")({
    component: () => (
        <PanelLayout header={<ViewHeader title="Views" />}>
            <EmptyState
                icon={<LayoutGrid />}
                title="Nothing here yet"
                description="Saved filters over your issues will show up here."
            />
        </PanelLayout>
    ),
})
