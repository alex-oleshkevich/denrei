import { DocumentEditor } from "@denrei/editor"
import { BlockState } from "@denrei/kit/components/app/block-state"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { type FormEvent, useRef, useState } from "react"
import { createPortal } from "react-dom"
import {
    type IssueData,
    type StatusData,
    useProjectIssues,
    useReferenceChips,
    useReferenceSources,
    useWorkspacePeople,
} from "@/features/issues"
import type { ProjectData } from "@/features/projects"
import { useFileTransfer } from "@/lib/uploads"
import type { PlanPaneProps } from "../plan-pane"
import { ScratchpadStatus } from "./ScratchpadStatus"
import { SCRATCHPAD_MAX_LENGTH, usePlanScratchpad } from "./scratchpad-data"

const ALMOST_FULL_LENGTH = 95_000
const NO_ISSUES: readonly IssueData[] = []
const NO_STATUSES: readonly StatusData[] = []

export default function ScratchpadPane({ workspace, plan, toolbar }: PlanPaneProps) {
    const { scratchpad, error, retry, save } = usePlanScratchpad(workspace, plan.plan_id)
    const [isTyping, setTyping] = useState(false)
    // The editor keeps what is being typed when another person's text arrives, so the save names this one.
    const startedFrom = useRef<string>(undefined)

    if (error && !scratchpad)
        return (
            <BlockState
                loadingLabel="Loading scratchpad"
                error={error}
                errorTitle="Could not load the scratchpad"
                onRetry={retry}
            />
        )

    if (!scratchpad)
        return (
            <div
                role="status"
                aria-label="Loading scratchpad"
                className="doc-column flex flex-col gap-3 pt-8 max-md:pt-4"
            >
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
            </div>
        )

    const { text, state } = scratchpad
    const isTooLong = text.length > SCRATCHPAD_MAX_LENGTH
    const notes = {
        workspace,
        text,
        onSave: (next: string) => {
            setTyping(false)
            const base = startedFrom.current
            startedFrom.current = undefined
            if (next !== text) void save(next, base)
        },
    }

    return (
        <div
            // The editor reports a change only after a pause.
            onInput={(event: FormEvent) => {
                if (event.target instanceof HTMLInputElement) return
                startedFrom.current ??= text
                setTyping(true)
            }}
            className="doc-column flex min-h-full shrink-0 flex-col pt-6 pb-12 max-md:pt-4"
        >
            {toolbar &&
                createPortal(
                    <ScratchpadStatus
                        state={isTyping ? "saving" : state}
                        isTooLong={isTooLong}
                        onRetry={() => void save(text)}
                    />,
                    toolbar,
                )}
            <p className="pb-4 text-fg-tertiary text-meta">
                Workspace members can see these notes. Create does not copy them.
            </p>
            {isTooLong ? (
                <p role="alert" className="sticky top-0 z-10 bg-panel py-2 text-error text-ui">
                    These notes are too long to save. Make them shorter than 100,000 characters.
                </p>
            ) : (
                text.length > ALMOST_FULL_LENGTH && (
                    <p role="status" className="sticky top-0 z-10 bg-panel py-2 text-fg-secondary text-ui">
                        The scratchpad is almost full. It holds 100,000 characters.
                    </p>
                )
            )}
            {plan.project ? <ProjectNotes project={plan.project} {...notes} /> : <Notes {...notes} />}
        </div>
    )
}

type NotesProps = {
    workspace: string
    text: string
    onSave: (text: string) => void
    project?: ProjectData
    issues?: readonly IssueData[]
    statuses?: readonly StatusData[]
}

function ProjectNotes({ project, ...notes }: NotesProps & { project: ProjectData }) {
    const { issues, statuses } = useProjectIssues(notes.workspace, project.project_id)
    return <Notes project={project} issues={issues} statuses={statuses} {...notes} />
}

function Notes({ workspace, text, onSave, project, issues = NO_ISSUES, statuses = NO_STATUSES }: NotesProps) {
    const { people, assignable } = useWorkspacePeople(workspace)
    const { renderLinkedReference } = useReferenceChips(workspace, project, issues, statuses, people)
    const references = useReferenceSources(workspace, project, undefined, issues, statuses, assignable)
    const { upload, resolveFile } = useFileTransfer(workspace)

    return (
        <DocumentEditor
            value={text}
            onCommit={onSave}
            references={references}
            renderReference={renderLinkedReference}
            upload={upload}
            resolveFile={resolveFile}
            placeholder="Ideas, links, sketches. Type / for blocks, [[ or # for objects, @ for people."
            aria-label="Scratchpad"
        />
    )
}
