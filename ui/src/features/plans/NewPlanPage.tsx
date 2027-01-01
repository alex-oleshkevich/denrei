import { RadioList } from "@denrei/kit/components/app/radio-list"
import { Button } from "@denrei/kit/components/ui/button"
import { Link, useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import { usePageCommandContext } from "@/commands"
import { useWorkspaceProjects } from "@/features/projects"
import { NewSessionComposer, type NewSessionInput, ProjectChip, StartView, useAgentChoices } from "@/features/sessions"
import { ShellHeader } from "@/layouts/PanelLayout"
import type { CarryTo } from "@/lib/carried-text"
import { type NewPlanInput, usePlanActions } from "./plans-data"
import { reportFailure } from "./use-plan-commands"

const STARTS = [
    { value: "draft", label: "Draft first", description: "The agent drafts the plan, and you correct it." },
    { value: "grill", label: "Grill me", description: "The agent asks you questions, and drafts after that." },
] as const
type Start = (typeof STARTS)[number]["value"]

const GRILL_PROMPT = "Grill me first: ask me about the open decisions, and draft the plan after that."

export type NewPlanPageProps = { workspace: string }

export function NewPlanPage({ workspace }: NewPlanPageProps) {
    const navigate = useNavigate()
    const { agents, agentsState, retry } = useAgentChoices(workspace)
    const { projects } = useWorkspaceProjects(workspace)
    const { create } = usePlanActions(workspace)
    const [projectId, setProjectId] = useState("")
    const [firstStep, setFirstStep] = useState<Start>("draft")
    const [isCreating, setCreating] = useState(false)
    const isGrilled = firstStep === "grill"

    const start = async (input: NewPlanInput, carryTo?: CarryTo) => {
        const { plan_id, session_id } = await create(input)
        if (session_id) carryTo?.(session_id)
        await navigate({
            to: "/$workspace/plans/$plan_id",
            params: { workspace, plan_id },
            search: { chat: input.text ? true : undefined },
        })
    }

    const startEmpty = () => {
        setCreating(true)
        start({ project_id: projectId || undefined })
            .catch(reportFailure)
            .finally(() => setCreating(false))
    }
    // The title of the plan comes from the first line, so the request to grill goes last.
    const startWithAgent = (input: NewSessionInput, carryTo: CarryTo) =>
        start(isGrilled ? { ...input, text: `${input.text}\n\n${GRILL_PROMPT}` } : input, carryTo)
    const toggleGrill = () => setFirstStep(isGrilled ? "draft" : "grill")
    usePageCommandContext({ newPlan: isCreating ? undefined : { startEmpty, isGrilled, toggleGrill } })

    return (
        <>
            <ShellHeader
                crumbs={[
                    { label: "Plans", render: <Link to="/$workspace/plans" params={{ workspace }} /> },
                    { label: "New plan" },
                ]}
            />
            <StartView
                title="What do you want to build?"
                description="Describe the feature. The agent drafts epics and issues, and you decide what to create."
                isDockedOnPhone
            >
                <RadioList label="How to start" value={firstStep} options={STARTS} onChange={setFirstStep} />
                <NewSessionComposer
                    workspace={workspace}
                    agents={agents}
                    agentsState={agentsState}
                    onRetryAgents={retry}
                    projectId={projectId || undefined}
                    autoFocus
                    onStart={startWithAgent}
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
            </StartView>
        </>
    )
}
