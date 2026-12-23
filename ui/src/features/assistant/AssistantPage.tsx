import { useState } from "react"
import { NewSessionComposer, ProjectChip, useNewSession } from "@/features/sessions"
import { ShellHeader } from "@/layouts/PanelLayout"

export type AssistantPageProps = { workspace: string }

export function AssistantPage({ workspace }: AssistantPageProps) {
    const { agents, agentsState, onRetryAgents, projects, onStart } = useNewSession(workspace, {
        chatRoute: "/$workspace/assistant/$session_id",
    })
    const [projectId, setProjectId] = useState("")

    return (
        <>
            <ShellHeader crumbs={[{ label: "Assistant" }]} />
            <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-4 px-4 pb-16">
                <div className="flex flex-col gap-1.5">
                    <h2 className="font-medium text-fg-primary text-heading">How can I help?</h2>
                    <p className="text-fg-tertiary text-ui">Ask an agent about your work.</p>
                </div>
                <NewSessionComposer
                    workspace={workspace}
                    agents={agents}
                    agentsState={agentsState}
                    onRetryAgents={onRetryAgents}
                    projectId={projectId || undefined}
                    autoFocus
                    onStart={onStart}
                    projectChip={<ProjectChip projects={projects} value={projectId} onChange={setProjectId} />}
                />
            </div>
        </>
    )
}
