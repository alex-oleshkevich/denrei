import { Button } from "@denrei/kit/components/ui/button"
import { Link, useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import { useWorkspaceProjects } from "@/features/projects"
import { NewSessionComposer, ProjectChip, useAgentChoices } from "@/features/sessions"
import { ShellHeader } from "@/layouts/PanelLayout"
import { type NewPlanInput, usePlanActions } from "./plans-data"
import { reportFailure } from "./use-plan-commands"

export type NewPlanPageProps = { workspace: string }

export function NewPlanPage({ workspace }: NewPlanPageProps) {
    const navigate = useNavigate()
    const { agents, agentsState, retry } = useAgentChoices(workspace)
    const { projects } = useWorkspaceProjects(workspace)
    const { create } = usePlanActions(workspace)
    const [projectId, setProjectId] = useState("")
    const [isCreating, setCreating] = useState(false)

    const start = async (input: NewPlanInput) => {
        const { plan_id } = await create(input)
        await navigate({ to: "/$workspace/plans/$plan_id", params: { workspace, plan_id } })
    }

    const startEmpty = () => {
        setCreating(true)
        start({ project_id: projectId || undefined })
            .catch(reportFailure)
            .finally(() => setCreating(false))
    }

    return (
        <>
            <ShellHeader
                crumbs={[
                    { label: "Plans", render: <Link to="/$workspace/plans" params={{ workspace }} /> },
                    { label: "New plan" },
                ]}
            />
            <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-4 px-4 pb-16">
                <div className="flex flex-col gap-1.5">
                    <h2 className="font-medium text-fg-primary text-heading">What do you want to build?</h2>
                    <p className="text-fg-tertiary text-ui">
                        Describe the feature. The agent drafts epics and issues, and you decide what to create.
                    </p>
                </div>
                <NewSessionComposer
                    workspace={workspace}
                    agents={agents}
                    agentsState={agentsState}
                    onRetryAgents={retry}
                    projectId={projectId || undefined}
                    autoFocus
                    onStart={start}
                    projectChip={<ProjectChip projects={projects} value={projectId} onChange={setProjectId} />}
                />
                <Button
                    variant="ghost"
                    disabled={isCreating}
                    onClick={startEmpty}
                    className="-ml-2.5 self-start text-fg-tertiary hover:text-fg-primary"
                >
                    Start without an agent
                </Button>
            </div>
        </>
    )
}
