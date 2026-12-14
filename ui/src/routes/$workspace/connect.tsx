import { createFileRoute } from "@tanstack/react-router"
import { ConnectAgent } from "@/features/connect"
import { ShellHeader } from "@/layouts/PanelLayout"

export const Route = createFileRoute("/$workspace/connect")({
    component: () => (
        <>
            <ShellHeader crumbs={[{ label: "Connect an agent" }]} />
            <ConnectAgent appUrl={location.origin} />
        </>
    ),
})
