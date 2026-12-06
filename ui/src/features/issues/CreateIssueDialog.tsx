import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Person } from "@denrei/kit/components/app/people"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { Chip } from "@denrei/kit/components/app/pills"
import { Button } from "@denrei/kit/components/ui/button"
import { Kbd } from "@denrei/kit/components/ui/kbd"
import { Textarea } from "@denrei/kit/components/ui/textarea"
import { toast } from "@denrei/kit/components/ui/toast"
import { formatForDisplay } from "@tanstack/react-hotkeys"
import { type KeyboardEvent, useCallback, useRef, useState } from "react"
import type { ProjectData } from "@/features/projects"
import { ApiError } from "@/lib/api"
import { IssuePropertyPickers } from "./IssuePropertyPickers"
import { issueKey } from "./issue-format"
import { PRIORITY_LABELS, PriorityIcon, StatusIcon, TYPE_LABELS, TypeIcon } from "./issue-icons"
import type { IssueChange, IssueData, IssueInput, IssueType, StatusData } from "./issues-data"
import { ProjectPicker } from "./ProjectPicker"
import type { PropertyPicker } from "./use-issue-properties"

const DIALOG_WIDTH_PX = 720
const SUBMIT_KEYS = formatForDisplay("Mod+Enter", { parts: true })
const NETWORK_ERROR_MESSAGE = "Could not reach the server. Try again."

export type CreateIssueDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    projects: readonly ProjectData[]
    projectId: string
    onProjectChange: (projectId: string) => void
    statuses: readonly StatusData[]
    isLoadingStatuses?: boolean
    hasStatusesError?: boolean
    onRetryStatuses?: () => void
    people: readonly PersonOption[]
    assignable: readonly PersonOption[]
    defaultStatusId?: string
    onCreate: (input: IssueInput) => Promise<IssueData>
    onOpenIssue: (key: string) => void
}

export function CreateIssueDialog({ open, ...props }: CreateIssueDialogProps) {
    return open ? <CreateIssueForm {...props} /> : null
}

type Draft = {
    status_id: string | undefined
    priority: number
    type: IssueType | undefined
    assignee_id: string | null
}

const EMPTY_DRAFT: Draft = { status_id: undefined, priority: 0, type: undefined, assignee_id: null }

function errorMessage(error: unknown): string {
    if (!(error instanceof ApiError)) return NETWORK_ERROR_MESSAGE
    return Object.values(error.fields)[0] ?? error.message
}

function CreateIssueForm({
    onOpenChange,
    projects,
    projectId,
    onProjectChange,
    statuses,
    isLoadingStatuses,
    hasStatusesError,
    onRetryStatuses,
    people,
    assignable,
    defaultStatusId,
    onCreate,
    onOpenIssue,
}: Omit<CreateIssueDialogProps, "open">) {
    const titleRef = useRef<HTMLInputElement>(null)
    const descriptionRef = useRef<HTMLTextAreaElement>(null)
    const [draft, setDraft] = useState<Draft>(() => ({ ...EMPTY_DRAFT, status_id: defaultStatusId }))
    const [hasTitle, setHasTitle] = useState(false)
    const [createMore, setCreateMore] = useState(false)
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [error, setError] = useState<string>()
    const [openPicker, setOpenPicker] = useState<PropertyPicker | null>(null)
    const onPickerOpenChange = useCallback(
        (picker: PropertyPicker) => (next: boolean) => setOpenPicker(next ? picker : null),
        [],
    )
    const change = useCallback((next: IssueChange) => setDraft((previous) => ({ ...previous, ...next })), [])

    const project = projects.find((candidate) => candidate.project_id === projectId)
    const status =
        statuses.find((candidate) => candidate.status_id === draft.status_id) ??
        statuses.find((candidate) => candidate.category === "backlog")
    const canSubmit = hasTitle && status !== undefined

    const submit = async () => {
        if (!canSubmit || isSubmitting || !project || !status) return
        if (!draft.type) {
            setOpenPicker("type")
            return
        }
        setIsSubmitting(true)
        setError(undefined)
        try {
            const issue = await onCreate({
                title: titleRef.current?.value.trim() ?? "",
                type: draft.type,
                description: descriptionRef.current?.value.trim() ?? "",
                status_id: status.status_id,
                priority: draft.priority,
                assignee_id: draft.assignee_id,
            })
            const key = issueKey(project, issue)
            toast.add({
                title: `Created ${key}`,
                description: issue.title,
                type: "success",
                actionProps: { children: "Open", onClick: () => onOpenIssue(key) },
            })
            if (createMore) {
                if (titleRef.current) titleRef.current.value = ""
                if (descriptionRef.current) descriptionRef.current.value = ""
                setHasTitle(false)
                titleRef.current?.focus()
            } else {
                onOpenChange(false)
            }
        } catch (caught) {
            setError(errorMessage(caught))
        } finally {
            setIsSubmitting(false)
        }
    }
    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            void submit()
        }
    }

    return (
        <DialogShell
            open
            onOpenChange={onOpenChange}
            title="New issue"
            crumb={project?.key}
            onSubmit={submit}
            createMore={{ checked: createMore, onChange: setCreateMore }}
            footerStart={
                hasStatusesError ? (
                    <div className="flex min-w-0 items-center gap-2">
                        <p role="alert" className="min-w-0 truncate text-error text-meta">
                            Could not load statuses.
                        </p>
                        <Button variant="ghost" size="sm" type="button" onClick={onRetryStatuses}>
                            Retry
                        </Button>
                    </div>
                ) : isLoadingStatuses ? (
                    <p className="text-fg-tertiary text-meta">Loading statuses…</p>
                ) : (
                    error && (
                        <p role="alert" className="min-w-0 truncate text-error text-meta">
                            {error}
                        </p>
                    )
                )
            }
            primary={{
                label: isSubmitting ? "Creating…" : "Create issue",
                disabled: !canSubmit || isSubmitting,
                hint: <Kbd className="-mr-1 bg-transparent text-inherit max-sm:hidden">{SUBMIT_KEYS.join("")}</Kbd>,
            }}
            width={DIALOG_WIDTH_PX}
        >
            {/* biome-ignore lint/a11y/noStaticElementInteractions: Cmd+Enter submits from any field of the form */}
            <div onKeyDown={onKeyDown} className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                    <input
                        ref={titleRef}
                        // biome-ignore lint/a11y/noAutofocus: the dialog opens to type a title
                        autoFocus
                        onChange={(event) => setHasTitle(event.target.value.trim().length > 0)}
                        onKeyDown={(event) => {
                            if (event.key === "Enter" && !event.metaKey && !event.ctrlKey) {
                                event.preventDefault()
                                descriptionRef.current?.focus()
                            }
                        }}
                        maxLength={255}
                        placeholder="Issue title"
                        aria-label="Issue title"
                        className="h-row bg-transparent font-medium text-fg-primary text-subtitle outline-none placeholder:text-fg-quaternary"
                    />
                    <Textarea
                        ref={descriptionRef}
                        placeholder="Add description…"
                        aria-label="Description"
                        className="min-h-28 border-0 bg-transparent px-0 text-ui focus-visible:ring-0 dark:bg-transparent"
                    />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                    <ProjectPicker
                        projects={projects}
                        value={projectId}
                        onChange={(next) => {
                            onProjectChange(next)
                            change({ status_id: undefined })
                        }}
                    >
                        <Chip
                            icon={project && <InitialMark name={project.name} hue={project.hue} />}
                            label={project?.name ?? "Project"}
                        />
                    </ProjectPicker>
                    <IssuePropertyPickers
                        values={{ ...draft, status_id: status?.status_id }}
                        statuses={statuses}
                        people={people}
                        assignable={assignable}
                        onChange={change}
                        open={openPicker}
                        onOpenChange={onPickerOpenChange}
                        trigger={(property, { status: current, assignee }) => {
                            if (property === "status")
                                return (
                                    <Chip
                                        icon={current && <StatusIcon status={current} />}
                                        label={current?.name ?? "Status"}
                                    />
                                )
                            if (property === "priority")
                                return (
                                    <Chip
                                        icon={<PriorityIcon priority={draft.priority} />}
                                        label={draft.priority === 0 ? "Priority" : PRIORITY_LABELS[draft.priority]}
                                    />
                                )
                            if (property === "type")
                                return (
                                    <Chip
                                        icon={draft.type && <TypeIcon type={draft.type} />}
                                        label={draft.type ? TYPE_LABELS[draft.type] : "Type"}
                                    />
                                )
                            return (
                                <Chip
                                    icon={<Person person={assignee} size={16} />}
                                    label={assignee?.name ?? "Assignee"}
                                />
                            )
                        }}
                    />
                </div>
            </div>
        </DialogShell>
    )
}
