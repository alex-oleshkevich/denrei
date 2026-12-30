import { DocumentEditor } from "@denrei/editor"
import { BlockState } from "@denrei/kit/components/app/block-state"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { type FormEvent, useState } from "react"
import { createPortal } from "react-dom"
import { commandActions, commandIdsOf, usePageCommandContext } from "@/commands"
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
import { useUnsavedGuard } from "@/lib/use-unsaved-guard"
import type { PlanPaneProps } from "../plan-pane"
import { ScratchpadStatus } from "./ScratchpadStatus"
import { SCRATCHPAD_MAX_LENGTH, usePlanScratchpad } from "./scratchpad-data"

const ALMOST_FULL_LENGTH = 95_000
const NO_ISSUES: readonly IssueData[] = []
const NO_STATUSES: readonly StatusData[] = []
const DRAFT_COMMAND_IDS = commandIdsOf("planScratchpad")

type RecoveredDraftProps = { restore: () => void; discard: () => void }

/** Notes that an earlier visit could not save. */
function RecoveredDraft(planScratchpad: RecoveredDraftProps) {
    usePageCommandContext({ planScratchpad })

    return (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-band px-3 py-2 text-ui">
            <span className="min-w-0 flex-1">This browser has notes that were not saved.</span>
            {commandActions(DRAFT_COMMAND_IDS, { planScratchpad }).map(
                (action) =>
                    "onSelect" in action && (
                        <Button
                            key={action.id}
                            variant="outline"
                            size="sm"
                            className="max-md:h-touch"
                            onClick={action.onSelect}
                        >
                            {action.label}
                        </Button>
                    ),
            )}
        </div>
    )
}

export default function ScratchpadPane({ workspace, plan, toolbar }: PlanPaneProps) {
    const { scratchpad, recovered, discardRecovered, error, retry, save } = usePlanScratchpad(workspace, plan.plan_id)
    const [isTyping, setTyping] = useState(false)
    useUnsavedGuard(isTyping || (scratchpad !== undefined && scratchpad.state !== "saved"))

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
        // A new edit would take the place of the notes that are on offer.
        editable: !recovered,
        onSave: (next: string, base: string) => {
            setTyping(false)
            if (next !== text) void save(next, base)
        },
    }

    return (
        <div
            // The editor reports a change only after a pause.
            onInput={(event: FormEvent) => {
                if (!(event.target instanceof HTMLInputElement)) setTyping(true)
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
            {recovered && (
                <RecoveredDraft restore={() => void save(recovered.text, recovered.base)} discard={discardRecovered} />
            )}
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
    editable: boolean
    onSave: (text: string, base: string) => void
    project?: ProjectData
    issues?: readonly IssueData[]
    statuses?: readonly StatusData[]
}

function ProjectNotes({ project, ...notes }: NotesProps & { project: ProjectData }) {
    const { issues, statuses } = useProjectIssues(notes.workspace, project.project_id)
    return <Notes project={project} issues={issues} statuses={statuses} {...notes} />
}

function Notes({ workspace, text, editable, onSave, project, issues = NO_ISSUES, statuses = NO_STATUSES }: NotesProps) {
    const { people, assignable } = useWorkspacePeople(workspace)
    const { renderLinkedReference } = useReferenceChips(workspace, project, issues, statuses, people)
    const references = useReferenceSources(workspace, project, undefined, issues, statuses, assignable)
    const { upload, resolveFile } = useFileTransfer(workspace)

    return (
        <DocumentEditor
            value={text}
            editable={editable}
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
