import { createFileRoute } from "@tanstack/react-router"
import { UserRound } from "lucide-react"
import { EmptyState, ViewHeader } from "@/components/app/chrome"
import { PanelLayout } from "@/layouts/PanelLayout"

export const Route = createFileRoute("/$workspace/my-issues")({
    component: () => (
        <PanelLayout header={<ViewHeader title="My issues" />}>
            <EmptyState
                icon={<UserRound />}
                title="Nothing here yet"
                description="The issues assigned to you will show up here."
            />
        </PanelLayout>
    ),
})
