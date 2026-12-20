import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { Pill } from "@denrei/kit/components/app/pills"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { SettingsBox, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { CircleCheck, CirclePause, GitFork, Unplug } from "lucide-react"
import { useState } from "react"
import { commandActions, usePageCommandContext } from "@/commands"

const SKELETON_ROW_IDS = ["first", "second"]

export type CodeHostData = {
    code_host_id: string
    account_name: string
    state: "active" | "suspended" | "disconnected"
}

export type GithubSectionProps = {
    accounts: readonly CodeHostData[]
    isConfigured: boolean
    isLoading?: boolean
    error?: string
    actionError?: string
    isStarting?: boolean
    onRetry: () => void
    onConnect: () => void
    onSignIn: () => void
    onDisconnect: (code_host_id: string) => void
}

const STATE_PILL = {
    active: <Pill icon={<CircleCheck className="text-status-completed" />}>Connected</Pill>,
    suspended: <Pill icon={<CirclePause />}>Suspended</Pill>,
    disconnected: <Pill icon={<Unplug />}>Disconnected</Pill>,
}

export function GithubSection({
    accounts,
    isConfigured,
    isLoading = false,
    error,
    actionError,
    isStarting = false,
    onRetry,
    onConnect,
    onSignIn,
    onDisconnect,
}: GithubSectionProps) {
    const [disconnecting, setDisconnecting] = useState<CodeHostData>()
    const [onlyConnectable, ...otherConnectable] = accounts.filter((account) => account.state !== "disconnected")
    const codeHostOf = (account: CodeHostData) => ({ disconnect: () => setDisconnecting(account) })
    usePageCommandContext({
        github: isConfigured && !isStarting ? { connect: onConnect, signIn: onSignIn } : undefined,
        codeHost: onlyConnectable && otherConnectable.length === 0 ? codeHostOf(onlyConnectable) : undefined,
    })

    if (!isConfigured) {
        return (
            <EmptyState
                icon={<GitFork />}
                title="This Denrei has no GitHub App yet"
                description="Add the GITHUB_APP_ values to the environment."
            />
        )
    }

    const connect = (
        <Button disabled={isStarting} onClick={onConnect}>
            Connect GitHub
        </Button>
    )

    return (
        <div className="@container/panel flex flex-col gap-4">
            <div className="flex gap-2">
                <Button className="ml-auto" variant="outline" disabled={isStarting} onClick={onSignIn}>
                    Sign in with GitHub
                </Button>
                {connect}
            </div>
            {actionError && (
                <p role="alert" className="text-error text-ui">
                    {actionError}
                </p>
            )}
            {error && (
                <div role="alert" className="flex flex-col items-center gap-3 py-10 text-center text-ui">
                    <p className="text-error">{error}</p>
                    <Button variant="outline" onClick={onRetry}>
                        Retry
                    </Button>
                </div>
            )}
            {isLoading && (
                <SettingsBox>
                    {SKELETON_ROW_IDS.map((row_id) => (
                        <div key={row_id} className="flex min-h-14 items-center gap-3 p-4">
                            <Skeleton className="h-4 w-40" />
                        </div>
                    ))}
                </SettingsBox>
            )}
            {!isLoading && !error && accounts.length === 0 && (
                <EmptyState icon={<GitFork />} title="No GitHub account connected" action={connect} />
            )}
            {accounts.length > 0 && (
                <SettingsBox>
                    {accounts.map((account) => (
                        <SettingsRow
                            key={account.code_host_id}
                            columns
                            title={account.account_name}
                            control={
                                <>
                                    {STATE_PILL[account.state]}
                                    {account.state !== "disconnected" && (
                                        <RowMenu
                                            label={`Actions for ${account.account_name}`}
                                            getActions={() =>
                                                commandActions(["disconnect-code-host"], {
                                                    codeHost: codeHostOf(account),
                                                })
                                            }
                                        />
                                    )}
                                </>
                            }
                        />
                    ))}
                </SettingsBox>
            )}
            <ConfirmDialog
                open={disconnecting !== undefined}
                onOpenChange={(open) => !open && setDisconnecting(undefined)}
                title={`Disconnect ${disconnecting?.account_name}?`}
                description="Denrei stops reading its pull requests. Linked pull requests stay on their issues with their last known state. The Denrei app stays installed on GitHub."
                confirmLabel="Disconnect"
                onConfirm={() => disconnecting && onDisconnect(disconnecting.code_host_id)}
            />
        </div>
    )
}
