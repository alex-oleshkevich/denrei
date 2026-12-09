import { EmptyState } from "@denrei/kit/components/app/chrome"
import { createFileRoute } from "@tanstack/react-router"
import { UserRound } from "lucide-react"
import { ShellHeader } from "@/layouts/PanelLayout"

export const Route = createFileRoute("/$workspace/my-issues")({
    component: () => (
        <>
            <ShellHeader crumbs={[{ label: "My issues" }]} />
            <EmptyState
                icon={<UserRound />}
                title="Nothing here yet"
                description="The issues assigned to you will show up here."
            />
        </>
    ),
})
