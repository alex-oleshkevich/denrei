import type { PullRequestChecks, PullRequestItem } from "@denrei/kit/components/app/pull-requests"
import { Button } from "@denrei/kit/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@denrei/kit/components/ui/popover"
import { safeUrl } from "@denrei/kit/lib/safe-url"
import { CircleX, FileText, GitPullRequest, Link2, MessageSquareText, Server } from "lucide-react"
import type { ReactNode } from "react"
import {
    DEPLOYMENT_STATE,
    deploymentState,
    ExternalAddress,
    pullRequestNumber,
} from "@/features/environments/environment-parts"
import type { IssueEnvironmentData } from "@/features/environments/environments-data"
import type { CriterionData } from "./IssueCriteria"
import type { ReferenceItem } from "./references-data"

const PULL_REQUEST_LINK = /^https:\/\/github\.com\/[^/?#]+\/[^/?#]+\/pull\/\d+(?=$|[/?#])/i
const CHECKS_LABELS: Record<PullRequestChecks, string> = {
    passing: "Checks passing",
    failing: "Checks failing",
    running: "Checks running",
}

/** A source is undefined while it loads. */
export type EvidenceSources = {
    pullRequests?: readonly PullRequestItem[]
    environments?: readonly IssueEnvironmentData[]
    references?: readonly ReferenceItem[]
}

type Proof = {
    name: string
    icon: ReactNode
    link?: { url?: string; text?: string }
    state?: string
    isFailed?: boolean
    isLastKnown?: boolean
}

// Owner, repository and the whole number, so #8 is never #88.
const pullRequestOf = (url: string) => url.match(PULL_REQUEST_LINK)?.[0].toLowerCase()

const asFolder = (url: string) => new URL(url, location.origin).href.replace(/\/?$/, "/")

function linkProof(
    url: string,
    pullRequests: readonly PullRequestItem[],
    environments: readonly IssueEnvironmentData[],
) {
    const other: Proof = { name: "Link", icon: <Link2 />, link: { url } }
    if (!safeUrl(url)) return other

    const address = pullRequestOf(url)
    const pullRequest = address && pullRequests.find(({ href }) => pullRequestOf(href) === address)
    if (pullRequest) {
        const { number, checks, href, isLastKnown } = pullRequest
        return {
            name: `#${number}`,
            icon: <GitPullRequest />,
            link: { url: href, text: `Pull request #${number}` },
            state: checks ? CHECKS_LABELS[checks] : undefined,
            isFailed: checks === "failing",
            isLastKnown,
        }
    }

    const preview = environments.find(
        (environment) =>
            environment.pull_request_url &&
            safeUrl(environment.url ?? undefined) &&
            asFolder(url).startsWith(asFolder(environment.url ?? "")),
    )
    if (preview?.pull_request_url) {
        const state = deploymentState(preview.latest_deployment, preview.latest_deployment)
        return {
            name: "Preview",
            icon: <Server />,
            link: { url, text: `Preview #${pullRequestNumber(preview.pull_request_url)}` },
            state: state === "failed" ? "Deployment failed" : DEPLOYMENT_STATE[state].label,
            isFailed: state === "failed",
        }
    }

    return other
}

function proofOf(
    { evidence_url, evidence_reference_id, evidence_note }: CriterionData,
    { pullRequests, environments, references }: EvidenceSources,
): Proof | undefined {
    if (evidence_reference_id) {
        if (!references) return
        const reference = references.find(({ reference_id }) => reference_id === evidence_reference_id)
        if (reference)
            return {
                name: reference.file_id ? "File" : "Link",
                icon: reference.file_id ? <FileText /> : <Link2 />,
                link: { url: reference.href, text: reference.name },
            }
    } else if (evidence_url) {
        return pullRequests && environments ? linkProof(evidence_url, pullRequests, environments) : undefined
    }
    return evidence_note ? { name: "Note", icon: <MessageSquareText /> } : undefined
}

export type CriterionEvidenceProps = { criterion: CriterionData; sources: EvidenceSources; defaultOpen?: boolean }

/** The proof of a passed criterion: a short item that opens the note and the link. */
export function CriterionEvidence({ criterion, sources, defaultOpen }: CriterionEvidenceProps) {
    const proof = proofOf(criterion, sources)
    if (!proof) return null
    const { name, icon, link, state, isFailed, isLastKnown } = proof
    const description = [state, isLastKnown && "Last known state"].filter(Boolean).join(", ")
    const href = safeUrl(link?.url)

    return (
        <Popover defaultOpen={defaultOpen}>
            <PopoverTrigger
                render={
                    <Button
                        variant="ghost"
                        size="xs"
                        aria-label={["Evidence:", name, description].filter(Boolean).join(" ")}
                        title={description || undefined}
                        className="font-normal text-fg-tertiary text-meta max-md:min-w-touch"
                    />
                }
            >
                {isFailed ? <CircleX className="text-error" /> : icon}
                {name}
            </PopoverTrigger>
            <PopoverContent align="end" sheetTitle="Evidence" aria-label="Evidence">
                {isFailed && (
                    <p className="flex items-center gap-1.5 text-fg-primary text-ui">
                        <CircleX aria-hidden className="size-3.5 text-error" />
                        {state}
                    </p>
                )}
                {criterion.evidence_note && (
                    <p className="wrap-anywhere text-fg-secondary text-ui">{criterion.evidence_note}</p>
                )}
                {href ? (
                    <ExternalAddress url={href}>{link?.text}</ExternalAddress>
                ) : link ? (
                    <p className="wrap-anywhere text-fg-secondary text-meta">{link.text ?? link.url}</p>
                ) : (
                    <p className="text-fg-tertiary text-meta">The agent’s own word</p>
                )}
            </PopoverContent>
        </Popover>
    )
}
