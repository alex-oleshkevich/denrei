import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ListRow, type ListRowProps, RowTitleLink, TwoLineRow } from "@denrei/kit/components/app/list"
import { Person, type PersonData } from "@denrei/kit/components/app/people"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { Plus, Server } from "lucide-react"
import { memo, type ReactElement } from "react"
import { type GroupedItem, GroupedRows } from "@/features/releases"
import { withContextMenu } from "@/hoc/withContextMenu"
import { compactAgo } from "@/lib/dates"
import {
    DEPLOYMENT_STATE,
    DeploymentIcon,
    ExternalAddress,
    environmentState,
    IssueLink,
    olderLiveText,
    pullRequestNumber,
    shortSha,
} from "./environment-parts"
import type { EnvironmentData, IssueRef } from "./environments-data"

export type EnvironmentsListProps = {
    environments: readonly EnvironmentData[]
    actors: Readonly<Record<string, PersonData>>
    issueLink: (issue: IssueRef) => ReactElement
    isLoading?: boolean
    error?: string
    onRetry: () => void
    onNew?: () => void
    onOpen: (environment_id: string) => void
    /** The row the pointer or the focus is on, which the command palette acts on. */
    onCursor?: (environment_id: string) => void
    getActions: (environment_id: string) => readonly RowMenuAction[]
}

export function EnvironmentsList({
    environments,
    isLoading,
    error,
    onRetry,
    onNew,
    ...rowProps
}: EnvironmentsListProps) {
    return (
        <BlockState
            error={error}
            errorTitle="Could not load environments"
            onRetry={onRetry}
            isLoading={isLoading}
            loadingLabel="Loading environments"
            empty={
                environments.length === 0 && (
                    <EmptyState
                        icon={<Server />}
                        title="No environments yet"
                        description="An environment is a place where your code runs, such as Staging. A script, CI or an agent reports each deployment here."
                        action={
                            onNew && (
                                <Button onClick={onNew}>
                                    <Plus /> New environment
                                </Button>
                            )
                        }
                    />
                )
            }
        >
            <GroupedRows
                label="Environments"
                items={listItems(environments)}
                renderRow={(environment, props) => (
                    <EnvironmentRow {...props} {...rowProps} environment={environment} />
                )}
            />
        </BlockState>
    )
}

function listItems(environments: readonly EnvironmentData[]): GroupedItem<EnvironmentData>[] {
    const groups = [
        { label: "Permanent", rows: environments.filter((environment) => !environment.pull_request_url) },
        { label: "Previews", rows: environments.filter((environment) => environment.pull_request_url) },
    ]
    return groups.flatMap(({ label, rows }): GroupedItem<EnvironmentData>[] =>
        rows.length === 0
            ? []
            : [
                  { type: "band", key: `band:${label}`, label },
                  ...rows.map((row) => ({ type: "row" as const, key: row.environment_id, row })),
              ],
    )
}

type EnvironmentRowProps = Omit<ListRowProps, "children"> &
    Pick<EnvironmentsListProps, "actors" | "issueLink" | "onOpen" | "onCursor" | "getActions"> & {
        environment: EnvironmentData
    }

const EnvironmentRowView = memo(function EnvironmentRowView({
    environment,
    actors,
    issueLink,
    onOpen,
    onCursor,
    getActions,
    className,
    ...props
}: EnvironmentRowProps) {
    const { environment_id, name, url, pull_request_url, issue, latest_deployment } = environment
    const state = environmentState(environment)
    const stateLabel = DEPLOYMENT_STATE[state].label
    const olderLive = olderLiveText(environment)
    const actor = latest_deployment?.actor_id ? actors[latest_deployment.actor_id] : undefined
    const age = latest_deployment && compactAgo(latest_deployment.created_at)
    const commit = latest_deployment?.sha ? shortSha(latest_deployment.sha) : latest_deployment?.ref
    const isMobile = useIsMobile()

    if (isMobile) {
        return (
            <TwoLineRow
                {...props}
                onFocus={() => onCursor?.(environment_id)}
                className={className}
                icon={<DeploymentIcon state={state} />}
                title={name}
                meta={[
                    stateLabel,
                    age,
                    commit,
                    olderLive,
                    pull_request_url && `#${pullRequestNumber(pull_request_url)}`,
                    issue?.issue_key,
                    actor?.name,
                ]
                    .filter(Boolean)
                    .join(" · ")}
                render={<button type="button" className="text-left" onClick={() => onOpen(environment_id)} />}
                trailing={<RowMenu label={`Actions for ${name}`} getActions={() => getActions(environment_id)} />}
            />
        )
    }
    return (
        <ListRow
            {...props}
            onFocus={() => onCursor?.(environment_id)}
            onPointerMove={() => onCursor?.(environment_id)}
            className={className}
        >
            <DeploymentIcon state={state} />
            <span className="flex min-w-0 flex-1 items-center gap-2">
                <RowTitleLink
                    link={<button type="button" onClick={() => onOpen(environment_id)} />}
                    title={name}
                    className="truncate text-left"
                >
                    {name}
                </RowTitleLink>
                {pull_request_url && (
                    <ExternalAddress url={pull_request_url} className="shrink-0 tabular-nums">
                        #{pullRequestNumber(pull_request_url)}
                    </ExternalAddress>
                )}
                {issue && (
                    <RowColumn priority={3}>
                        <IssueLink issue={issue} link={issueLink(issue)} className="shrink-0" />
                    </RowColumn>
                )}
            </span>
            <RowColumn priority={2}>
                <span className="tabular w-16 @5xl/panel:w-36 shrink-0 truncate text-fg-tertiary text-meta">
                    {commit}
                    {latest_deployment?.sha && latest_deployment.ref && (
                        <RowColumn priority={4}> · {latest_deployment.ref}</RowColumn>
                    )}
                </span>
            </RowColumn>
            <span className="tabular w-36 @5xl/panel:w-44 shrink-0 truncate text-fg-secondary text-meta">
                {stateLabel}
                {olderLive && <span className="text-fg-tertiary"> · {olderLive}</span>}
            </span>
            <RowColumn priority={3}>
                <span className="flex w-44 @5xl/panel:w-56 min-w-0 shrink-0">
                    {url && <ExternalAddress url={url} />}
                </span>
            </RowColumn>
            <RowColumn priority={1}>
                <span className="tabular flex w-16 shrink-0 items-center justify-end gap-1.5 text-fg-tertiary text-meta">
                    {age}
                    {actor && <Person person={actor} />}
                </span>
            </RowColumn>
            <RowMenu
                label={`Actions for ${name}`}
                getActions={() => getActions(environment_id)}
                className="relative -mr-2"
            />
        </ListRow>
    )
})

const EnvironmentRow = withContextMenu(EnvironmentRowView, ({ environment, getActions }) =>
    getActions(environment.environment_id),
)
