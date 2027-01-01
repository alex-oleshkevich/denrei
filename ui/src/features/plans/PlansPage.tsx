import { Toolbar } from "@denrei/kit/components/app/chrome"
import { CollapsibleLabel } from "@denrei/kit/components/app/responsive"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { Button } from "@denrei/kit/components/ui/button"
import { Link, useNavigate } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { useCallback, useState } from "react"
import { usePageCommandContext } from "@/commands"
import { useWorkspaceProjects } from "@/features/projects"
import { ShellHeader } from "@/layouts/PanelLayout"
import { PlanList } from "./PlanList"
import { usePlanActions, usePlans } from "./plans-data"
import { PLANS_PAGE, usePlanRemoval } from "./use-plan-commands"

export type PlansPageProps = { workspace: string }

export function PlansPage({ workspace }: PlansPageProps) {
    const navigate = useNavigate()
    const [query, setQuery] = useState("")
    const { plans, isLoading, error, retry } = usePlans(workspace)
    const actions = usePlanActions(workspace)
    const { projects } = useWorkspaceProjects(workspace)
    const remove = usePlanRemoval(actions)
    usePageCommandContext({ plansPage: PLANS_PAGE })
    const hasNoPlans = !isLoading && !error && plans.length === 0

    const openPlan = useCallback(
        (plan_id: string) => void navigate({ to: "/$workspace/plans/$plan_id", params: { workspace, plan_id } }),
        [navigate, workspace],
    )

    return (
        <>
            <ShellHeader
                crumbs={[{ label: "Plans" }]}
                create={
                    <Button
                        variant="ghost"
                        nativeButton={false}
                        render={<Link to="/$workspace/plans/new" params={{ workspace }} />}
                    >
                        <Plus />
                        <CollapsibleLabel>New plan</CollapsibleLabel>
                    </Button>
                }
                toolbar={
                    !hasNoPlans && (
                        <Toolbar
                            left={
                                <SearchField
                                    label="Search plans"
                                    placeholder="Search plans"
                                    value={query}
                                    onValueChange={setQuery}
                                    className="w-48 max-md:w-full"
                                />
                            }
                        />
                    )
                }
            />
            <PlanList
                workspace={workspace}
                plans={plans}
                projects={projects}
                isLoading={isLoading}
                error={error}
                onRetry={retry}
                query={query}
                onClearSearch={() => setQuery("")}
                onRename={actions.rename}
                onRemove={remove}
                onSetProject={actions.setProject}
                onOpenPlan={openPlan}
            />
        </>
    )
}
