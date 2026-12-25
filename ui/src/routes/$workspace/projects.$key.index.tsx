import { createFileRoute, redirect } from "@tanstack/react-router"

export const Route = createFileRoute("/$workspace/projects/$key/")({
    beforeLoad: ({ params }) => {
        throw redirect({ to: "/$workspace/projects/$key/$section", params: { ...params, section: "issues" } })
    },
})
