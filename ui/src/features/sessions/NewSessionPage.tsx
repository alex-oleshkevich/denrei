import { ShellHeader } from "@/layouts/PanelLayout"
import { NewSessionComposer } from "./NewSessionComposer"
import { sessionsCrumb } from "./SessionHeader"
import { useNewSession } from "./use-new-session"

export type NewSessionPageProps = { workspace: string }

export function NewSessionPage({ workspace }: NewSessionPageProps) {
    const newSession = useNewSession(workspace)

    return (
        <>
            <ShellHeader crumbs={[sessionsCrumb(workspace), { label: "New session" }]} />
            <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-4 px-4 pb-16">
                <h2 className="font-medium text-fg-primary text-heading">Start a session</h2>
                <NewSessionComposer workspace={workspace} {...newSession} />
            </div>
        </>
    )
}
