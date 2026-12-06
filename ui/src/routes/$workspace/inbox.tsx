import { EmptyState, ViewHeader } from "@denrei/kit/components/app/chrome"
import { createFileRoute } from "@tanstack/react-router"
import { Inbox } from "lucide-react"
import { PanelLayout } from "@/layouts/PanelLayout"

export const Route = createFileRoute("/$workspace/inbox")({
    component: () => (
        <PanelLayout header={<ViewHeader title="Inbox" />}>
            <EmptyState
                icon={<Inbox />}
                title="Nothing here yet"
                description="Notifications that need your attention will show up here."
            />
        </PanelLayout>
    ),
})
