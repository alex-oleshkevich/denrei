import { ConnectFlow } from "@denrei/kit/components/app/connect-flow"
import { InstallationPicker } from "@denrei/kit/components/app/installation-picker"
import { Button, buttonVariants } from "@denrei/kit/components/ui/button"
import { useMutation, useQuery } from "@tanstack/react-query"
import { createFileRoute, Link, Navigate } from "@tanstack/react-router"
import { useState } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { requireUser } from "@/auth/guards"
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
    const callback = useQuery({
        queryKey: ["github-callback", search],
        queryFn: () => api<CallbackResult>("POST", "/api/github/callback", search, getToken),
        retry: false,
        staleTime: Number.POSITIVE_INFINITY,
    })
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
    const error = pick.error ?? callback.error
    const back = result && (
        <Link
            to="/$workspace/settings/integrations/github"
            params={{ workspace: result.workspace_slug }}
            className={buttonVariants({ variant: "outline" })}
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

    return (
        <main className="mx-auto w-full max-w-md px-4 pt-24">
            {error ? (
                <ConnectFlow
                    state="error"
                    title="Could not connect GitHub"
                    description={error.message}
                    actions={
                        back ?? (
                            <Link to="/" className={buttonVariants({ variant: "outline" })}>
                                Go to Denrei
                            </Link>
                        )
                    }
                />
            ) : result?.status === "requested" ? (
                <ConnectFlow state="request-sent" title="Request sent" description={result.message} actions={back} />
            ) : result?.status === "pick" ? (
                <ConnectFlow
                    state="choose"
                    title="Choose a GitHub account"
                    description="Denrei connects the installation you pick to this workspace."
                    actions={
                        result.installations.length > 0 && (
                            <>
                                {back}
                                <Button disabled={!installation_id || pick.isPending} onClick={() => pick.mutate()}>
                                    Connect
                                </Button>
                            </>
                        )
                    }
                >
                    <InstallationPicker
                        installations={result.installations.map((installation) => ({
                            installation_id: installation.installation_id,
                            account: installation.account_name,
                        }))}
                        value={installation_id}
                        onChange={setInstallationId}
                        emptyAction={back}
                    />
                </ConnectFlow>
            ) : (
                <ConnectFlow state="pending" title="Connecting GitHub…" />
            )}
        </main>
    )
}
