import { createFileRoute } from "@tanstack/react-router"
import { homeRedirect, requireUser } from "@/auth/guards"

export const Route = createFileRoute("/")({
    beforeLoad: async ({ context }) => {
        throw homeRedirect(await requireUser(context, "/"))
    },
})
