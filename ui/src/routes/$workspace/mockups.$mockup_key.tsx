import { createFileRoute } from "@tanstack/react-router"
import { MockupPage } from "@/features/plans/design/mockups/MockupPage"

// The shell reads a param named `key` as the key of the open project.
export const Route = createFileRoute("/$workspace/mockups/$mockup_key")({
    staticData: { title: "Mockup" },
    component: MockupRoute,
})

function MockupRoute() {
    const { workspace, mockup_key } = Route.useParams()
    return <MockupPage key={mockup_key} workspace={workspace} mockupKey={mockup_key} />
}
