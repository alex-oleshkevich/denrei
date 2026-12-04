import { createFileRoute } from "@tanstack/react-router"
import { homeRedirect, requireUser } from "@/auth/guards"

// `/` has no page: it sends the user to their workspace, to the name step, or (via requireUser) to sign-in.
export const Route = createFileRoute("/")({
    beforeLoad: async ({ context }) => {
        throw homeRedirect(await requireUser(context, "/"))
    },
})
