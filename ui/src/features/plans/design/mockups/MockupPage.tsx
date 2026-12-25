import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Link } from "@tanstack/react-router"
import { LayoutTemplate } from "lucide-react"
import { useCallback } from "react"
import { ShellHeader } from "@/layouts/PanelLayout"
import type { PlanEdits } from "../../plan-pane"
import { usePlan, usePlanActions } from "../../plans-data"
import { MockupScreen } from "./MockupScreen"
import type { MockupView } from "./mockup-cache"
import { useMockup } from "./mockup-queries"

const NO_ISSUES = [] as const
const doNothing = () => {}

export type MockupPageProps = { workspace: string; mockupKey: string }

export function MockupPage({ workspace, mockupKey }: MockupPageProps) {
    const { mockup, isLoading, notFound, error, retry } = useMockup(workspace, mockupKey)
    if (mockup && !notFound)
        return mockup.plan ? (
            <PlannedMockup workspace={workspace} mockup={mockup} planId={mockup.plan.plan_id} />
        ) : (
            <MockupScreen
                workspace={workspace}
                mockup={mockup}
                issues={NO_ISSUES}
                onRetryIssues={doNothing}
                onChangeIssue={doNothing}
            />
        )

    const home = <Link to="/$workspace/mockups" params={{ workspace }} />
    const crumbs = [
        { id: "mockups", label: "Mockups", render: home },
        { id: mockupKey, label: mockupKey },
    ]
    const wayBack = { home, homeLabel: "Back to mockups", homeIcon: <LayoutTemplate /> }

    return (
        <>
            <ShellHeader crumbs={crumbs} />
            {isLoading ? (
                <div role="status" aria-label="Loading mockup" className="flex flex-1 justify-center p-6">
                    <Skeleton className="h-[70vh] w-full max-w-[375px]" />
                </div>
            ) : notFound ? (
                <NotFoundState line="Mockup not found" {...wayBack} />
            ) : (
                <ErrorState line={error} onReload={retry} {...wayBack} />
            )}
        </>
    )
}

type PlannedMockupProps = { workspace: string; mockup: MockupView; planId: string }

/** Approval writes to the draft issues of the plan, so it waits for them. */
function PlannedMockup({ workspace, mockup, planId }: PlannedMockupProps) {
    const { plan, error, retry } = usePlan(workspace, planId)
    const { changeItem } = usePlanActions(workspace)
    const changeIssue = useCallback<PlanEdits["onChange"]>(
        (plan_item_id, change) => void changeItem(planId, plan_item_id, change),
        [changeItem, planId],
    )

    return (
        <MockupScreen
            workspace={workspace}
            mockup={mockup}
            issues={plan?.issues}
            issuesError={plan ? undefined : error}
            onRetryIssues={retry}
            onChangeIssue={changeIssue}
        />
    )
}
