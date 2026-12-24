import { KeyboardInset } from "@denrei/kit/components/ui/mobile-sheet"
import { Link } from "@tanstack/react-router"
import { ProjectHeader } from "@/features/projects"
import { ShellHeader } from "@/layouts/PanelLayout"
import { NewSessionComposer } from "./NewSessionComposer"
import { sessionsCrumb } from "./SessionHeader"
import { useNewSession } from "./use-new-session"

export type NewSessionPageProps = { workspace: string; projectKey?: string }

export function NewSessionPage({ workspace, projectKey }: NewSessionPageProps) {
    const newSession = useNewSession(workspace, projectKey)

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
            <KeyboardInset>
                <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-4 px-4 pb-16 max-md:mb-(--keyboard-inset) max-md:justify-end max-md:pb-safe-keyboard">
                    <h2 className="font-medium text-fg-primary text-heading">Start a session</h2>
                    <NewSessionComposer workspace={workspace} autoFocus {...newSession} />
                </div>
            </KeyboardInset>
        </>
    )
}
