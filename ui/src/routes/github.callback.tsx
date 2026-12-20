import { InstallationPicker } from "@denrei/kit/components/app/installation-picker"
import { Button, buttonVariants } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { useMutation } from "@tanstack/react-query"
import { createFileRoute, Link, Navigate } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { requireUser } from "@/auth/guards"
import { AuthLayout } from "@/layouts/AuthLayout"
import { api } from "@/lib/api"

const CALLBACK_FIELDS = ["code", "state", "installation_id", "setup_action"] as const

type CallbackSearch = Partial<Record<(typeof CALLBACK_FIELDS)[number], string>>

type CallbackResult =
    | { status: "connected"; workspace_slug: string }
    | { status: "requested"; workspace_slug: string; message: string }
    | { status: "pick"; workspace_slug: string; installations: { installation_id: string; account_name: string }[] }

export const Route = createFileRoute("/github/callback")({
    staticData: { title: "GitHub" },
    validateSearch: (search): CallbackSearch =>
        Object.fromEntries(
            CALLBACK_FIELDS.flatMap((field) => {
                const value = search[field]
                return typeof value === "string" || typeof value === "number" ? [[field, String(value)]] : []
            }),
        ),
    beforeLoad: async ({ context, location }) => ({ user: await requireUser(context, location.href) }),
    component: GithubCallbackRoute,
})

function GithubCallbackRoute() {
    const search = Route.useSearch()
    const { getToken } = useAuthAdapter()
    const [installation_id, setInstallationId] = useState("")
    const callback = useMutation({
        mutationFn: () => api<CallbackResult>("POST", "/api/github/callback", search, getToken),
    })
    const { mutate: postCallback } = callback
    const posted = useRef(false)
    useEffect(() => {
        // The code is single use, and StrictMode runs this effect twice in development.
        if (posted.current || !search.state) return
        posted.current = true
        postCallback()
    }, [postCallback, search.state])
    const pick = useMutation({
        mutationFn: () =>
            api<CallbackResult>(
                "POST",
                "/api/github/installations",
                { state: search.state, installation_id },
                getToken,
            ),
    })
    const result = pick.data ?? callback.data
    const error =
        (pick.error ?? callback.error)?.message ??
        (search.state ? undefined : "The GitHub connection request is invalid or expired. Try again.")
    const back = result && (
        <Link
            to="/$workspace/settings/integrations/github"
            params={{ workspace: result.workspace_slug }}
            className={buttonVariants({ variant: "outline", size: "lg", className: "flex-1" })}
        >
            Back to GitHub settings
        </Link>
    )

    if (result?.status === "connected") {
        return (
            <Navigate
                to="/$workspace/settings/integrations/github"
                params={{ workspace: result.workspace_slug }}
                replace
            />
        )
    }

    if (error) {
        return (
            <AuthLayout title="Could not connect GitHub" description={error}>
                {back ?? (
                    <Link to="/" className={buttonVariants({ variant: "outline", size: "lg" })}>
                        Go to Denrei
                    </Link>
                )}
            </AuthLayout>
        )
    }

    if (result?.status === "requested") {
        return (
            <AuthLayout title="Request sent" description={result.message}>
                {back}
            </AuthLayout>
        )
    }

    if (result?.status === "pick") {
        return (
            <AuthLayout title="Choose a GitHub account">
                <InstallationPicker
                    installations={result.installations.map((installation) => ({
                        installation_id: installation.installation_id,
                        account: installation.account_name,
                    }))}
                    value={installation_id}
                    onChange={setInstallationId}
                    emptyAction={back}
                />
                {result.installations.length > 0 && (
                    <div className="flex gap-2">
                        {back}
                        <Button
                            size="lg"
                            className="flex-1"
                            disabled={!installation_id || pick.isPending}
                            onClick={() => pick.mutate()}
                        >
                            Connect
                        </Button>
                    </div>
                )}
            </AuthLayout>
        )
    }

    return (
        <AuthLayout title="Connecting GitHub…">
            <Skeleton className="h-8 w-full" />
        </AuthLayout>
    )
}
