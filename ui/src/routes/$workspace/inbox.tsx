import { createFileRoute, redirect } from "@tanstack/react-router"

export const Route = createFileRoute("/$workspace/inbox")({
    beforeLoad: ({ params }) => {
        throw redirect({ to: "/$workspace/", params })
    },
})
