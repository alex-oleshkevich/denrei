import { PropRow } from "@denrei/kit/components/app/properties"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Link } from "@tanstack/react-router"
import { CircleDashed, Workflow } from "lucide-react"
import { StatusIcon } from "@/features/issues"
import type { PlanIssue } from "../../plans-data"
import type { Mockup } from "../design-types"
import { matchesMockup } from "./approval"

export type MockupUsesProps = {
    workspace: string
    mockup: Pick<Mockup, "key" | "plan">
    /** The issues of its plan, once they are here. */
    issues: readonly PlanIssue[] | undefined
    error?: string
    onRetry: () => void
}

/** The plan of a mockup, and the issues whose criteria name it. */
export function MockupUses({ workspace, mockup, issues, error, onRetry }: MockupUsesProps) {
    const { key, plan } = mockup
    if (!plan) return <p className="px-2 py-1 text-fg-tertiary text-ui">It is not in a plan.</p>

    const planPlace = { to: "/$workspace/plans/$plan_id", params: { workspace, plan_id: plan.plan_id } } as const
    return (
        <>
            <PropRow icon={<Workflow />} render={<Link {...planPlace} />}>
                {plan.title}
            </PropRow>
            {error ? (
                <div role="alert" className="flex flex-col items-start gap-2 px-2 py-1 text-fg-secondary text-ui">
                    {error}
                    <Button variant="outline" size="sm" onClick={onRetry}>
                        Try again
                    </Button>
                </div>
            ) : issues ? (
                issues
                    .filter((issue) => matchesMockup(issue, key ?? ""))
                    .map(({ plan_item_id, title, issue }) => (
                        <PropRow
                            key={plan_item_id}
                            icon={issue ? <StatusIcon status={issue.status} /> : <CircleDashed />}
                            render={
                                issue ? (
                                    <Link to="/$workspace/issue/$key" params={{ workspace, key: issue.key }} />
                                ) : (
                                    <Link {...planPlace} search={{ tab: "outline" }} />
                                )
                            }
                        >
                            <span className="text-fg-tertiary">{issue?.key ?? "Draft"}</span>{" "}
                            {title || "Untitled issue"}
                        </PropRow>
                    ))
            ) : (
                <Skeleton role="status" aria-label="Loading its issues" className="mx-2 my-1.5 h-4" />
            )}
        </>
    )
}
