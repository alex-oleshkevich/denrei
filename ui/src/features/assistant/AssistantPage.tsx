import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Chip } from "@denrei/kit/components/app/pills"
import { ChevronDown, Sparkles } from "lucide-react"
import { useState } from "react"
import { ProjectPicker, useWorkspaceProjects } from "@/features/projects"
import { NewSessionComposer, useNewSession } from "@/features/sessions"
import { ShellHeader } from "@/layouts/PanelLayout"

export type AssistantPageProps = { workspace: string }

export function AssistantPage({ workspace }: AssistantPageProps) {
    const { agents, agentsState, onRetryAgents, onStart } = useNewSession(workspace, undefined, "assistant")
    const { projects } = useWorkspaceProjects(workspace)
    const [projectId, setProjectId] = useState("")
    const project = projects.find((candidate) => candidate.project_id === projectId)

    return (
        <>
            <ShellHeader crumbs={[{ label: "Assistant" }]} />
            <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-4 px-4 pb-16">
                <div className="flex flex-col gap-1.5">
                    <Sparkles aria-hidden className="size-5 text-fg-tertiary" />
                    <h2 className="font-medium text-fg-primary text-heading">How can I help?</h2>
                    <p className="text-fg-tertiary text-ui">Ask an agent about your work.</p>
                </div>
                <NewSessionComposer
                    workspace={workspace}
                    agents={agents}
                    agentsState={agentsState}
                    onRetryAgents={onRetryAgents}
                    projectId={project?.project_id}
                    autoFocus
                    onStart={onStart}
                    projectChip={
                        <ProjectPicker
                            projects={projects}
                            side="top"
                            placeholder="Choose project…"
                            noneLabel="No project"
                            value={projectId}
                            onChange={setProjectId}
                        >
                            <Chip
                                title="Project"
                                label={
                                    <span className="flex min-w-0 items-center gap-1.5">
                                        {project && <InitialMark name={project.name} hue={project.hue} />}
                                        <span className="min-w-0 truncate">{project?.name ?? "Project"}</span>
                                    </span>
                                }
                                icon={<ChevronDown />}
                                iconClassName="@max-sm/panel:hidden"
                                className="min-w-20 shrink flex-row-reverse"
                            />
                        </ProjectPicker>
                    }
                />
            </div>
        </>
    )
}
