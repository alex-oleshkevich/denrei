import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { SettingsBox, SettingsRow, SettingsToolbar } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { cn } from "@denrei/kit/lib/utils"
import { Circle, CirclePause, CircleX, GitFork, Plus, TriangleAlert } from "lucide-react"
import { type ComponentType, useCallback, useMemo, useRef, useState } from "react"
import { commandActions, isOverlayActive, usePageCommandContext } from "@/commands"

const SKELETON_ROW_IDS = ["first", "second"]

export type CodeHostData = {
    code_host_id: string
    account_name: string
    state: "active" | "suspended" | "disconnected"
}

export type GithubSectionProps = {
    accounts: readonly CodeHostData[]
    isConfigured: boolean | undefined
    isLoading?: boolean
    error?: string
    actionError?: string
    isStarting?: boolean
    onRetry: () => void
    onConnect: () => void
    onSignIn: () => void
    onDisconnect: (code_host_id: string) => void
}

const STATE: Record<
    CodeHostData["state"],
    { Icon: ComponentType<{ className?: string }>; word: string; tone: string }
> = {
    active: { Icon: Circle, word: "Connected", tone: "fill-current text-hue-green-solid" },
    suspended: { Icon: CirclePause, word: "Suspended", tone: "text-hue-orange-solid" },
    disconnected: { Icon: CircleX, word: "Disconnected", tone: "text-error" },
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
    const [focusedAccountId, setFocusedAccountId] = useState<string>()
    const rows = useRef<HTMLDivElement>(null)
    const disconnectTrigger = useRef<HTMLButtonElement>(null)
    const connectButton = useRef<HTMLButtonElement>(null)
    const connectable = useMemo(() => accounts.filter((account) => account.state !== "disconnected"), [accounts])
    const commandAccount =
        connectable.find((account) => account.code_host_id === focusedAccountId) ??
        (connectable.length === 1 ? connectable[0] : undefined)
    const codeHostOf = useCallback(
        (account: CodeHostData) => ({
            disconnect: () => {
                disconnectTrigger.current =
                    rows.current?.querySelector<HTMLButtonElement>(
                        `[data-code-host-id="${CSS.escape(account.code_host_id)}"] button`,
                    ) ?? null
                setDisconnecting(account)
            },
        }),
        [],
    )
    const accountList = useMemo(
        () => (
            <SettingsBox ref={rows}>
                {accounts.map((account) => {
                    const { Icon, word, tone } = STATE[account.state]
                    return (
                        <SettingsRow
                            key={account.code_host_id}
                            columns
                            icon={<GitFork />}
                            title={account.account_name}
                            meta={
                                <span className="flex min-w-0 items-center gap-1.5 text-fg-secondary text-ui">
                                    <Icon aria-hidden className={cn("size-3.5 shrink-0", tone)} />
                                    <span className="shrink-0">{word}</span>
                                </span>
                            }
                            menu={
                                <span className="md:w-[28px]" data-code-host-id={account.code_host_id}>
                                    {account.state !== "disconnected" && (
                                        <RowMenu
                                            label={`Actions for ${account.account_name}`}
                                            onFocus={() => setFocusedAccountId(account.code_host_id)}
                                            onBlur={() => {
                                                if (!isOverlayActive("command")) setFocusedAccountId(undefined)
                                            }}
                                            getActions={() =>
                                                commandActions(["disconnect-code-host"], {
                                                    codeHost: codeHostOf(account),
                                                })
                                            }
                                        />
                                    )}
                                </span>
                            }
                        />
                    )
                })}
            </SettingsBox>
        ),
        [accounts, codeHostOf],
    )
    usePageCommandContext({
        github: isConfigured && !isStarting ? { connect: onConnect, signIn: onSignIn } : undefined,
        codeHost: isConfigured && commandAccount ? codeHostOf(commandAccount) : undefined,
    })

    if (isConfigured === false) {
        return (
            <EmptyState
                icon={<GitFork />}
                title="This Denrei has no GitHub App yet"
                description="Add the GITHUB_APP_ values to the environment."
            />
        )
    }

    return (
        <div className="@container/panel flex flex-col gap-4">
            {isConfigured && (
                <SettingsToolbar
                    className="mb-0 max-md:mb-0"
                    actions={
                        <>
                            <Button variant="outline" disabled={isStarting} onClick={onSignIn}>
                                Sign in with GitHub
                            </Button>
                            <Button ref={connectButton} disabled={isStarting} onClick={onConnect}>
                                <Plus />
                                Connect GitHub
                            </Button>
                        </>
                    }
                />
            )}
            {actionError && (
                <p role="alert" className="text-error text-ui">
                    {actionError}
                </p>
            )}
            {error && (
                <div role="alert" className="flex flex-col items-center gap-3 py-10 text-center text-ui">
                    <p className="flex items-center gap-1.5 text-error">
                        <TriangleAlert aria-hidden className="size-4 shrink-0" />
                        {error}
                    </p>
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
            {isConfigured && !error && accounts.length === 0 && (
                <EmptyState icon={<GitFork />} title="No GitHub account connected" />
            )}
            {accounts.length > 0 && accountList}
            <ConfirmDialog
                open={disconnecting !== undefined}
                finalFocus={disconnectTrigger}
                onOpenChange={(open) => !open && setDisconnecting(undefined)}
                title={`Disconnect ${disconnecting?.account_name}?`}
                description="Denrei stops reading its pull requests. Linked pull requests stay on their issues with their last known state. The Denrei app stays installed on GitHub."
                confirmLabel="Disconnect"
                onConfirm={() => {
                    if (!disconnecting) return

                    disconnectTrigger.current = connectButton.current
                    onDisconnect(disconnecting.code_host_id)
                }}
            />
        </div>
    )
}
