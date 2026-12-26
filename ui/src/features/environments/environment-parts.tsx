import { useRender } from "@base-ui/react/use-render"
import { cn } from "@denrei/kit/lib/utils"
import {
    ArrowUpRight,
    CircleCheck,
    CircleDashed,
    CircleSlash,
    CircleX,
    Clock,
    History,
    LoaderCircle,
} from "lucide-react"
import type { ReactElement, ReactNode } from "react"
import type { DeploymentData, DeploymentStatus, EnvironmentData, IssueRef } from "./environments-data"

const SHORT_SHA_LENGTH = 7

/** What a person sees: a succeeded deployment is "live" only until a newer one succeeds. */
export type DeploymentState = Exclude<DeploymentStatus, "succeeded"> | "live" | "previous" | "none"

export const DEPLOYMENT_STATE: Record<DeploymentState, { label: string; icon: ReactNode }> = {
    none: { label: "Not deployed", icon: <CircleDashed className="text-status-backlog" /> },
    requested: { label: "Requested", icon: <Clock className="text-status-unstarted" /> },
    running: { label: "Deploying", icon: <LoaderCircle className="text-status-started motion-safe:animate-spin" /> },
    live: { label: "Live", icon: <CircleCheck className="text-hue-green-solid" /> },
    previous: { label: "Previous", icon: <History className="text-fg-tertiary" /> },
    failed: { label: "Failed", icon: <CircleX className="text-error" /> },
    canceled: { label: "Replaced", icon: <CircleSlash className="text-status-canceled" /> },
}

export function deploymentState(deployment: DeploymentData | null, live: DeploymentData | null): DeploymentState {
    if (!deployment) return "none"
    if (deployment.status !== "succeeded") return deployment.status
    return deployment.deployment_id === live?.deployment_id ? "live" : "previous"
}

export const environmentState = (environment: EnvironmentData) =>
    deploymentState(environment.latest_deployment, environment.live_deployment)

export type DeploymentIconProps = { state: DeploymentState; className?: string }

export function DeploymentIcon({ state, className }: DeploymentIconProps) {
    return (
        <span aria-hidden className={cn("grid size-4 shrink-0 place-items-center [&_svg]:size-3.5", className)}>
            {DEPLOYMENT_STATE[state].icon}
        </span>
    )
}

export const shortSha = (sha: string) => sha.slice(0, SHORT_SHA_LENGTH)

/** "c116569 · main", or the part that is known. */
export function deploymentRef({ ref, sha }: Pick<DeploymentData, "ref" | "sha">) {
    return [sha && shortSha(sha), ref].filter(Boolean).join(" · ")
}

/** "8b08b1b is live", while a newer deployment did not succeed. */
export function olderLiveText({ latest_deployment, live_deployment }: EnvironmentData) {
    if (!live_deployment || latest_deployment?.deployment_id === live_deployment.deployment_id) return undefined
    return `${live_deployment.sha ? shortSha(live_deployment.sha) : "Older"} is live`
}

export const pullRequestNumber = (url: string) => url.match(/\/pull\/(\d+)/)?.[1]

const withoutScheme = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "")

export type ExternalAddressProps = { url: string; className?: string; children?: ReactNode }

export function ExternalAddress({ url, className, children }: ExternalAddressProps) {
    return (
        <a
            href={url}
            target="_blank"
            rel="noreferrer"
            title={url}
            className={cn(
                "relative flex min-w-0 items-center gap-0.5 rounded-sm text-fg-secondary text-meta outline-none hover:text-fg-primary hover:underline focus-visible:ring-2 focus-visible:ring-focus max-md:min-h-touch",
                className,
            )}
        >
            <span className="truncate">{children ?? withoutScheme(url)}</span>
            <ArrowUpRight aria-hidden className="size-3 shrink-0 text-fg-tertiary" />
        </a>
    )
}

export type IssueLinkProps = { issue: IssueRef; link: ReactElement; withTitle?: boolean; className?: string }

export function IssueLink({ issue, link, withTitle, className }: IssueLinkProps) {
    return useRender({
        render: link,
        props: {
            title: issue.title,
            className: cn(
                "relative flex min-w-0 gap-1.5 rounded-sm text-fg-secondary text-meta outline-none hover:text-fg-primary hover:underline focus-visible:ring-2 focus-visible:ring-focus max-md:min-h-touch max-md:items-center",
                className,
            ),
            children: (
                <>
                    <span className="tabular shrink-0 text-fg-tertiary">{issue.issue_key}</span>
                    {withTitle && <span className="truncate">{issue.title}</span>}
                </>
            ),
        },
    })
}
