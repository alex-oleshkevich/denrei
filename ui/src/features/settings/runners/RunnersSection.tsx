import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { CopyButton } from "@denrei/kit/components/app/copy-button"
import { SettingsBox } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Link } from "@tanstack/react-router"
import { ListFilter, Server } from "lucide-react"
import { useMemo, useState } from "react"
import { LabelFilter } from "./LabelFilter"
import { RunnerRow } from "./runner-rows"
import type { RunnerData } from "./runners-data"

const SKELETON_ROW_IDS = ["first", "second", "third"]

const labelTexts = ({ labels }: RunnerData) => Object.entries(labels).map(([key, value]) => `${key}=${value}`)

export type RunnersSectionProps = {
    workspace: string
    runners: readonly RunnerData[]
    canManage: boolean
    appUrl: string
    isLoading?: boolean
    error?: string
    onRetry: () => void
    onDelete: (runner_id: string) => void
}

export function RunnersSection({
    workspace,
    runners,
    canManage,
    appUrl,
    isLoading = false,
    error,
    onRetry,
    onDelete,
}: RunnersSectionProps) {
    const [selected, setSelected] = useState<readonly string[]>([])
    const [deleting, setDeleting] = useState<RunnerData>()
    const allLabels = useMemo(() => [...new Set(runners.flatMap(labelTexts))].sort(), [runners])
    const shown = useMemo(
        () => runners.filter((runner) => selected.every((label) => labelTexts(runner).includes(label))),
        [runners, selected],
    )
    const clear = () => setSelected([])
    const urlOption = appUrl === "https://denrei.dev" ? "" : ` --url ${appUrl}`
    const command = `just agent-image claude 0.117.1 &&
denrei-runner login${urlOption} &&
denrei-runner run${urlOption} --workspace ~/denrei-work --sandbox docker --env CLAUDE_CODE_OAUTH_TOKEN -- denrei-agent-claude:0.117.1`

    return (
        <div className="@container/panel flex flex-col gap-4">
            {allLabels.length > 0 && (
                <LabelFilter
                    labels={allLabels}
                    selected={selected}
                    onToggle={(label) =>
                        setSelected((current) =>
                            current.includes(label) ? current.filter((item) => item !== label) : [...current, label],
                        )
                    }
                    onClear={clear}
                />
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
                            <Skeleton className="size-5 rounded-full" />
                            <Skeleton className="h-4 w-40" />
                        </div>
                    ))}
                </SettingsBox>
            )}
            {!isLoading && !error && runners.length === 0 && (
                <EmptyState
                    icon={<Server />}
                    title="No runners yet"
                    description={
                        <>
                            <Link
                                to="/$workspace/settings/agents"
                                params={{ workspace }}
                                className="text-fg-secondary underline underline-offset-2 hover:text-fg-primary"
                            >
                                Add an agent
                            </Link>{" "}
                            in Settings. Export <code>CLAUDE_CODE_OAUTH_TOKEN</code> in your shell, then run these
                            commands from your Denrei checkout to build the Claude image locally and start your
                            installed runner.
                        </>
                    }
                    action={
                        <div className="flex w-full max-w-xl items-start gap-1.5 rounded-lg bg-band p-3 text-left">
                            <code className="min-w-0 flex-1 wrap-anywhere whitespace-pre-wrap font-mono text-fg-secondary text-meta">
                                {Array.from(command.matchAll(/\S+|\s+/g), ({ 0: word, index }) =>
                                    word.startsWith("--") ? (
                                        <span key={index} className="whitespace-nowrap">
                                            {word}
                                        </span>
                                    ) : (
                                        word
                                    ),
                                )}
                            </code>
                            <CopyButton text={command} what="command" label="Copy command" />
                        </div>
                    }
                />
            )}
            {runners.length > 0 && shown.length === 0 && (
                <EmptyState
                    icon={<ListFilter />}
                    title="No runners match"
                    description="Try other labels or clear the filters."
                    action={
                        <Button variant="outline" onClick={clear}>
                            Clear filters
                        </Button>
                    }
                />
            )}
            {shown.length > 0 && (
                <SettingsBox>
                    {shown.map((runner) => (
                        <RunnerRow
                            key={runner.runner_id}
                            runner={runner}
                            canDelete={canManage}
                            onDelete={setDeleting}
                        />
                    ))}
                </SettingsBox>
            )}
            <ConfirmDialog
                open={Boolean(deleting)}
                onOpenChange={(next) => !next && setDeleting(undefined)}
                title={`Delete ${deleting?.name}?`}
                description="The runner is signed out and disconnected at once. Sign it in again to bring it back."
                confirmLabel="Delete"
                onConfirm={() => deleting && onDelete(deleting.runner_id)}
            />
        </div>
    )
}
