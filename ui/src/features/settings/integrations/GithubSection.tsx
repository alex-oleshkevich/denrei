import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { ConnectionGroup } from "@denrei/kit/components/app/connection-group"
import { IntegrationHeader } from "@denrei/kit/components/app/integration-header"
import { PermissionList } from "@denrei/kit/components/app/permission-list"
import { Pill } from "@denrei/kit/components/app/pills"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { SettingsBox, SettingsGroup } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { CircleCheck, CirclePause, GitFork, LoaderCircle, Unplug } from "lucide-react"
import { useState } from "react"
import { commandActions, usePageCommandContext } from "@/commands"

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

const HIGHLIGHTS = [
    "Links a pull request to each issue whose key is in its title, such as “DEN-142 Retry webhooks”.",
    "Shows each linked pull request on its issue, with its state and CI checks.",
    "Adds a line to the issue activity when a pull request is opened, closed, merged or approved.",
    "Writes nothing to GitHub.",
]

const PERMISSIONS = [
    { name: "Metadata", access: "Read" },
    { name: "Pull requests", access: "Read" },
    { name: "Checks", access: "Read" },
    { name: "Commit statuses", access: "Read" },
    { name: "Organization members", access: "Read" },
]

const message = "p-4 text-fg-secondary text-ui"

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

    const status = isStarting ? (
        <Pill role="status" icon={<LoaderCircle className="motion-safe:animate-spin" />}>
            Connecting…
        </Pill>
    ) : accounts.some((account) => account.state === "active") ? (
        STATE_PILL.active
    ) : (
        <Pill>Not connected</Pill>
    )

    const fallback = !isConfigured ? (
        <p className={message}>This Denrei has no GitHub App yet. Add the GITHUB_APP_ values to the environment.</p>
    ) : isLoading ? (
        <p role="status" className={message}>
            Loading accounts…
        </p>
    ) : error ? (
        <div className="flex flex-wrap items-center gap-3 p-4 text-ui">
            <p role="alert" className="text-error">
                {error}
            </p>
            <Button variant="outline" onClick={onRetry}>
                Retry
            </Button>
        </div>
    ) : (
        <p className={message}>No GitHub account is connected.</p>
    )

    return (
        <>
            <IntegrationHeader
                logo={<GitFork />}
                name="GitHub"
                status={isConfigured && status}
                actions={
                    isConfigured && (
                        <>
                            <Button disabled={isStarting} onClick={onConnect}>
                                Connect GitHub
                            </Button>
                            <Button variant="outline" disabled={isStarting} onClick={onSignIn}>
                                Sign in with GitHub
                            </Button>
                        </>
                    )
                }
            />
            {actionError && (
                <p role="alert" className="mb-6 px-4 text-error text-ui">
                    {actionError}
                </p>
            )}
            <ConnectionGroup
                fallback={fallback}
                accounts={(isConfigured ? accounts : []).map((account) => ({
                    account_id: account.code_host_id,
                    name: account.account_name,
                    status: STATE_PILL[account.state],
                    action: account.state !== "disconnected" && (
                        <RowMenu
                            label={`Actions for ${account.account_name}`}
                            getActions={() =>
                                commandActions(["disconnect-code-host"], { codeHost: codeHostOf(account) })
                            }
                        />
                    ),
                }))}
            />
            <SettingsGroup title="What Denrei does with GitHub">
                <SettingsBox>
                    <ul className="flex list-disc flex-col gap-2 py-4 pr-4 pl-8 text-fg-secondary text-ui">
                        {HIGHLIGHTS.map((highlight) => (
                            <li key={highlight}>{highlight}</li>
                        ))}
                    </ul>
                </SettingsBox>
            </SettingsGroup>
            <PermissionList permissions={PERMISSIONS} />
            <ConfirmDialog
                open={disconnecting !== undefined}
                onOpenChange={(open) => !open && setDisconnecting(undefined)}
                title={`Disconnect ${disconnecting?.account_name}?`}
                description="Denrei stops reading its pull requests. Linked pull requests stay on their issues with their last known state. The Denrei app stays installed on GitHub."
                confirmLabel="Disconnect"
                onConfirm={() => disconnecting && onDisconnect(disconnecting.code_host_id)}
            />
        </>
    )
}
