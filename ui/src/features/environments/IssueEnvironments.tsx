import { useRender } from "@base-ui/react/use-render"
import { LoadedPropGroup } from "@denrei/kit/components/app/properties"
import type { ReactElement } from "react"
import {
    DEPLOYMENT_STATE,
    DeploymentIcon,
    deploymentState,
    ExternalAddress,
    pullRequestNumber,
} from "./environment-parts"
import type { IssueEnvironmentData } from "./environments-data"

export type IssueEnvironmentsProps = {
    environments: readonly IssueEnvironmentData[]
    isLoading: boolean
    hasError: boolean
    onRetry: () => void
    environmentLink: (environment: IssueEnvironmentData) => ReactElement
}

/** Where the issue runs: the preview of its pull request and the environments its code reached. */
export function IssueEnvironments({ environments, environmentLink, ...group }: IssueEnvironmentsProps) {
    return (
        <LoadedPropGroup title="Environments" {...group}>
            {environments.map((environment) => (
                <IssueEnvironmentRow
                    key={environment.environment_id}
                    environment={environment}
                    link={environmentLink(environment)}
                />
            ))}
        </LoadedPropGroup>
    )
}

type IssueEnvironmentRowProps = { environment: IssueEnvironmentData; link: ReactElement }

function IssueEnvironmentRow({ environment, link }: IssueEnvironmentRowProps) {
    const { name, url, pull_request_url, latest_deployment } = environment
    // A permanent environment is listed only when it has the issue, whatever happened to later deployments.
    const state = pull_request_url ? deploymentState(latest_deployment, latest_deployment) : "live"
    const nameLink = useRender({
        render: link,
        props: {
            title: name,
            className:
                "flex min-w-0 items-center rounded-sm font-medium text-fg-secondary outline-none hover:text-fg-primary hover:underline focus-visible:ring-2 focus-visible:ring-focus max-md:min-h-touch",
            children: (
                <span className="truncate">
                    {pull_request_url ? `Preview #${pullRequestNumber(pull_request_url)}` : name}
                </span>
            ),
        },
    })
    return (
        <div className="flex min-w-0 gap-2.5 px-2 py-1.5 text-ui">
            <DeploymentIcon state={state} className="h-lh max-md:h-touch" />
            <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-center gap-2">
                    {nameLink}
                    <span className="ml-auto shrink-0 text-fg-tertiary text-meta">{DEPLOYMENT_STATE[state].label}</span>
                </span>
                {url && <ExternalAddress url={url} />}
            </div>
        </div>
    )
}
