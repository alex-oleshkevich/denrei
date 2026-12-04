import { createFileRoute, redirect } from "@tanstack/react-router"

export const Route = createFileRoute("/$workspace_/settings/")({
    beforeLoad: ({ params }) => {
        throw redirect({ to: "/$workspace/settings/profile", params })
    },
})
