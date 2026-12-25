import { Link } from "@tanstack/react-router"
import { ProjectHeader } from "@/features/projects"
import { ShellHeader } from "@/layouts/PanelLayout"
import { NewSessionComposer } from "./NewSessionComposer"
import { sessionsCrumb } from "./SessionHeader"
import { StartView } from "./StartView"
import { useNewSession } from "./use-new-session"

export type NewSessionPageProps = { workspace: string; projectKey?: string }

export function NewSessionPage({ workspace, projectKey }: NewSessionPageProps) {
    const newSession = useNewSession(workspace, { projectKey })

    const header = projectKey ? (
        <ProjectHeader
            workspace={workspace}
            projectKey={projectKey}
            crumbs={[
                {
                    label: "Sessions",
                    render: <Link to="/$workspace/projects/$key/sessions" params={{ workspace, key: projectKey }} />,
                },
                { label: "New session" },
            ]}
        />
    ) : (
        <ShellHeader crumbs={[sessionsCrumb(workspace), { label: "New session" }]} />
    )

    return (
        <>
            {header}
            <StartView title="Start a session" isDockedOnPhone>
                <NewSessionComposer workspace={workspace} autoFocus {...newSession} />
            </StartView>
        </>
    )
}
