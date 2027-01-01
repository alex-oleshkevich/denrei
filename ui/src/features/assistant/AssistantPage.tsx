import { useState } from "react"
import { useWorkspaceProjects } from "@/features/projects"
import { NewSessionComposer, ProjectChip, StartView, useNewSession } from "@/features/sessions"
import { ShellHeader } from "@/layouts/PanelLayout"

export type AssistantPageProps = { workspace: string }

export function AssistantPage({ workspace }: AssistantPageProps) {
    const newSession = useNewSession(workspace, { chatRoute: "/$workspace/assistant/$session_id" })
    const { projects } = useWorkspaceProjects(workspace)
    const [projectId, setProjectId] = useState("")

    return (
        <>
            <ShellHeader crumbs={[{ label: "Assistant" }]} />
            <StartView title="How can I help?" description="Ask an agent about your work." isDockedOnPhone>
                <NewSessionComposer
                    workspace={workspace}
                    autoFocus
                    {...newSession}
                    onStart={(input, carryTo) => newSession.onStart({ ...input, plan_id: null }, carryTo)}
                    projectId={projectId || undefined}
                    projectChip={<ProjectChip projects={projects} value={projectId} onChange={setProjectId} />}
                />
            </StartView>
        </>
    )
}
