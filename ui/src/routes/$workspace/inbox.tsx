import { EmptyState } from "@denrei/kit/components/app/chrome"
import { createFileRoute } from "@tanstack/react-router"
import { Inbox } from "lucide-react"
import { ShellHeader } from "@/layouts/PanelLayout"

export const Route = createFileRoute("/$workspace/inbox")({
    staticData: { title: "Inbox" },
    component: () => (
        <>
            <ShellHeader crumbs={[{ label: "Inbox" }]} />
            <EmptyState
                icon={<Inbox />}
                title="Nothing here yet"
                description="Notifications that need your attention will show up here."
            />
        </>
    ),
})
