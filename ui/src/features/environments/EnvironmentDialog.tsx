import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { Person, type PersonData } from "@denrei/kit/components/app/people"
import { ShowMore } from "@denrei/kit/components/app/show-more"
import { Button } from "@denrei/kit/components/ui/button"
import { useAfterPaint } from "@denrei/kit/lib/use-after-paint"
import { Server } from "lucide-react"
import type { ReactElement } from "react"
import { ago } from "@/lib/dates"
import {
    DEPLOYMENT_STATE,
    DeploymentIcon,
    deploymentRef,
    deploymentState,
    ExternalAddress,
    IssueLink,
    pullRequestNumber,
} from "./environment-parts"
import type { DeploymentDetail, EnvironmentData, IssueRef, OlderState } from "./environments-data"

const DIALOG_WIDTH_PX = 600
const ISSUE_LINES = 3
// More than the dialog can show, so the rest of a long history does not delay its first frame.
const FIRST_PAINT_COUNT = 12

export type EnvironmentDialogProps = {
    environment: EnvironmentData
    deployments: readonly DeploymentDetail[]
    /** Set while the history is longer than the deployments given here. */
    onShowOlder?: () => void
    olderState?: OlderState
    isLoading?: boolean
    error?: string
    onRetry: () => void
    actors: Readonly<Record<string, PersonData>>
    issueLink: (issue: IssueRef) => ReactElement
    onClose: () => void
}

export function EnvironmentDialog({
    environment,
    deployments,
    onShowOlder,
    olderState,
    isLoading,
    error,
    onRetry,
    actors,
    issueLink,
    onClose,
}: EnvironmentDialogProps) {
    const { url, pull_request_url, issue } = environment
    const afterPaint = useAfterPaint()
    const shown = afterPaint ? deployments : deployments.slice(0, FIRST_PAINT_COUNT)
    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            title={environment.name}
            width={DIALOG_WIDTH_PX}
            secondary={{ label: "Close" }}
            description={
                (url || pull_request_url) && (
                    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                        {url && <ExternalAddress url={url} className="text-ui" />}
                        {pull_request_url && (
                            <ExternalAddress url={pull_request_url} className="text-ui">
                                Pull request #{pullRequestNumber(pull_request_url)}
                            </ExternalAddress>
                        )}
                        {issue && <IssueLink issue={issue} link={issueLink(issue)} withTitle />}
                    </span>
                )
            }
        >
            <BlockState
                isLoading={isLoading}
                loadingLabel="Loading deployments"
                error={error}
                errorTitle="Could not load deployments"
                onRetry={onRetry}
                empty={
                    deployments.length === 0 && (
                        <EmptyState
                            icon={<Server />}
                            title="No deployments yet"
                            description="A script, CI or an agent reports each deployment here."
                        />
                    )
                }
            >
                <ol aria-label="Deployments" className="flex flex-col divide-y divide-line-secondary">
                    {shown.map((deployment) => (
                        <DeploymentItem
                            key={deployment.deployment_id}
                            deployment={deployment}
                            environment={environment}
                            actor={deployment.actor_id ? actors[deployment.actor_id] : undefined}
                            issueLink={issueLink}
                        />
                    ))}
                </ol>
                {onShowOlder && (
                    <div className="mt-3 flex items-center gap-2">
                        <Button variant="ghost" size="sm" disabled={olderState === "loading"} onClick={onShowOlder}>
                            {olderState === "loading" ? "Loading…" : "Show older deployments"}
                        </Button>
                        {olderState === "failed" && (
                            <p role="alert" className="text-error text-meta">
                                Could not load older deployments.
                            </p>
                        )}
                    </div>
                )}
            </BlockState>
        </DialogShell>
    )
}

type DeploymentItemProps = {
    deployment: DeploymentDetail
    environment: EnvironmentData
    actor?: PersonData
    issueLink: (issue: IssueRef) => ReactElement
}

function DeploymentItem({ deployment, environment, actor, issueLink }: DeploymentItemProps) {
    const state = deploymentState(deployment, environment.live_deployment)
    const reference = deploymentRef(deployment)
    return (
        <li className="flex gap-2.5 py-3 first:pt-0 last:pb-0">
            <DeploymentIcon state={state} className="h-lh" />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex min-w-0 items-baseline gap-2">
                    <span className="font-medium text-fg-primary">{DEPLOYMENT_STATE[state].label}</span>
                    {reference && <span className="tabular min-w-0 truncate text-fg-tertiary">{reference}</span>}
                    <span className="ml-auto flex shrink-0 items-center gap-1.5 self-center text-fg-tertiary text-meta">
                        {ago(deployment.created_at)}
                        {actor && <Person person={actor} />}
                    </span>
                </div>
                {deployment.issues.length > 0 && (
                    <ShowMore lines={ISSUE_LINES}>
                        <ul aria-label="Issues">
                            {deployment.issues.map((issue) => (
                                <li key={issue.issue_id}>
                                    <IssueLink
                                        issue={issue}
                                        link={issueLink(issue)}
                                        withTitle
                                        className="inline-flex max-w-full"
                                    />
                                </li>
                            ))}
                        </ul>
                    </ShowMore>
                )}
                {deployment.error && (
                    <pre
                        // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll a long error
                        tabIndex={0}
                        className="wrap-anywhere max-h-48 overflow-y-auto whitespace-pre-wrap rounded-md bg-band p-2.5 font-mono text-fg-secondary text-meta outline-none focus-visible:ring-2 focus-visible:ring-focus"
                    >
                        {deployment.error}
                    </pre>
                )}
                {deployment.log_url && (
                    <ExternalAddress url={deployment.log_url} className="self-start">
                        View log
                    </ExternalAddress>
                )}
            </div>
        </li>
    )
}
