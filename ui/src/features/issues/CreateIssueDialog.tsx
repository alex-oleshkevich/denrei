import { DocumentEditor, type DocumentEditorProps, editorHasUnfinishedUploads, editorMarkdown } from "@denrei/editor"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Person } from "@denrei/kit/components/app/people"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { Chip, HueDot, Pill } from "@denrei/kit/components/app/pills"
import { Button } from "@denrei/kit/components/ui/button"
import { Kbd } from "@denrei/kit/components/ui/kbd"
import { toast } from "@denrei/kit/components/ui/toast"
import { formatForDisplay } from "@tanstack/react-hotkeys"
import { Boxes, CornerLeftUp, Rocket, X } from "lucide-react"
import { type KeyboardEvent, type ReactNode, useCallback, useMemo, useRef, useState } from "react"
import type { CreateIssueEpic, CreateIssueParent, CreateIssueRelease } from "@/commands"
import type { AppView } from "@/features/apps"
import { type ProjectData, ProjectPicker } from "@/features/projects"
import { LateFixDialog } from "@/features/releases/LateFixDialog"
import { releaseStatusLabel } from "@/features/releases/release-parts"
import type { ReleaseView } from "@/features/releases/releases-data"
import { ApiError } from "@/lib/api"
import { AppPicker, appNames } from "./AppPicker"
import { IssuePropertyPickers } from "./IssuePropertyPickers"
import { issueKey } from "./issue-format"
import { PRIORITY_LABELS, PriorityIcon, StatusIcon, TYPE_LABELS, TypeIcon } from "./issue-icons"
import {
    AVATAR_SIZE,
    type IssueChange,
    type IssueData,
    type IssueInput,
    type IssueType,
    type StatusCategory,
    type StatusData,
    TITLE_MAX_LENGTH,
} from "./issues-data"
import { LabelsChip } from "./LabelsChip"
import { offeredLabels, type WorkspaceLabel } from "./labels-data"
import { ReleasePicker } from "./ReleasePicker"
import type { PropertyPicker } from "./use-issue-properties"
import { useReleaseChange } from "./use-release-change"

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
    agents: readonly PersonOption[]
    workspace?: string
    labels: readonly WorkspaceLabel[]
    releases: readonly ReleaseView[]
    onReloadRelease: (release_id: string) => Promise<ReleaseView | undefined>
    apps: readonly AppView[]
    defaultStatusId?: string
    fallbackCategories?: readonly StatusCategory[]
    parent?: CreateIssueParent
    epic?: CreateIssueEpic
    release?: CreateIssueRelease
    descriptionEditor?: Pick<DocumentEditorProps, "references" | "renderReference" | "upload" | "resolveFile">
    onCreate: (input: IssueInput) => Promise<IssueData>
    onOpenIssue: (key: string) => void
}

export function CreateIssueDialog({ open, ...props }: CreateIssueDialogProps) {
    return open ? <CreateIssueForm {...props} /> : null
}

type Draft = {
    status_id: string | undefined
    priority: number
    type: IssueType
    assignee_id: string | null
    delegate_id: string | null
    label_ids: string[]
    release_id?: string | null
    app_ids: string[]
}

const BACKLOG: readonly StatusCategory[] = ["backlog"]
const EMPTY_DRAFT: Draft = {
    status_id: undefined,
    priority: 0,
    type: "task",
    assignee_id: null,
    delegate_id: null,
    label_ids: [],
    app_ids: [],
}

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
    agents,
    workspace,
    labels,
    releases,
    onReloadRelease,
    apps,
    defaultStatusId,
    fallbackCategories = BACKLOG,
    parent: initialParent,
    epic: initialEpic,
    release: initialRelease,
    descriptionEditor,
    onCreate,
    onOpenIssue,
}: Omit<CreateIssueDialogProps, "open">) {
    const titleRef = useRef<HTMLInputElement>(null)
    const descriptionRef = useRef<HTMLDivElement>(null)
    const [description, setDescription] = useState("")
    const [descriptionVersion, setDescriptionVersion] = useState(0)
    const [draft, setDraft] = useState<Draft>(() => ({
        ...EMPTY_DRAFT,
        status_id: defaultStatusId,
        release_id: initialRelease?.release_id,
    }))
    const [hasTitle, setHasTitle] = useState(false)
    const [parent, setParent] = useState(initialParent)
    const [epic, setEpic] = useState(initialEpic)
    const [createMore, setCreateMore] = useState(false)
    const [isSubmitting, setIsSubmitting] = useState(false)
    const isSubmittingRef = useRef(false)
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
        statuses.find((candidate) => fallbackCategories.includes(candidate.category))
    const canSubmit = hasTitle && status !== undefined
    const offered = useMemo(() => offeredLabels(labels, projectId), [labels, projectId])
    const pickedLabels = offered.filter((label) => draft.label_ids.includes(label.label_id))
    const release = releases.find((candidate) => candidate.release_id === draft.release_id)
    const pickedApps = appNames(draft.app_ids, apps)
    // A new issue has no sub-issues yet, so the late-fix dialog needs no issue list.
    const { save, lateFix } = useReleaseChange({
        releases,
        reloadRelease: onReloadRelease,
        projectKey: project?.key ?? "",
        issues: [],
        statuses,
    })

    const submit = async () => {
        if (!canSubmit || isSubmittingRef.current || !project || !status) return
        const editor = descriptionRef.current
        if (editor && editorHasUnfinishedUploads(editor)) {
            setError("Wait for uploads to finish or remove unfinished attachments.")
            return
        }
        const markdown = (editor && editorMarkdown(editor)) ?? description
        setDescription(markdown)
        isSubmittingRef.current = true
        setIsSubmitting(true)
        setError(undefined)
        try {
            const input = {
                title: titleRef.current?.value.trim() ?? "",
                type: draft.type,
                description: markdown.trim(),
                status_id: status.status_id,
                priority: draft.priority,
                assignee_id: draft.assignee_id,
                delegate_id: draft.delegate_id,
                label_ids: pickedLabels.map((label) => label.label_id),
                parent_id: parent?.issue_id,
                epic_id: epic?.epic_id,
                release_id: draft.release_id,
                app_ids: draft.app_ids,
            }
            let created: IssueData | undefined
            await save(input, async (next) => {
                created = await onCreate(next)
            })
            if (!created) return
            const issue = created
            const key = issueKey(project, issue)
            const isMissingLabels = issue.label_ids.length < pickedLabels.length
            toast.add({
                title: isMissingLabels ? `Created ${key}, labels not saved` : `Created ${key}`,
                description: issue.title,
                type: isMissingLabels ? "warning" : "success",
                actionProps: { children: "Open", onClick: () => onOpenIssue(key) },
            })
            if (createMore) {
                if (titleRef.current) titleRef.current.value = ""
                setHasTitle(false)
                titleRef.current?.focus()
                setDescription("")
                setDescriptionVersion((version) => version + 1)
            } else {
                onOpenChange(false)
            }
        } catch (caught) {
            setError(errorMessage(caught))
        } finally {
            isSubmittingRef.current = false
            setIsSubmitting(false)
        }
    }
    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
            event.preventDefault()
            event.stopPropagation()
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
                        <p role="alert" className="min-w-0 wrap-anywhere text-error text-meta">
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
            initialFocus={titleRef}
        >
            {/* biome-ignore lint/a11y/noStaticElementInteractions: Cmd+Enter submits from any field of the form */}
            <div onKeyDownCapture={onKeyDown} className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                    <input
                        ref={titleRef}
                        onChange={(event) => setHasTitle(event.target.value.trim().length > 0)}
                        readOnly={isSubmitting}
                        onKeyDown={(event) => {
                            if (
                                event.key === "Enter" &&
                                !event.metaKey &&
                                !event.ctrlKey &&
                                !event.nativeEvent.isComposing
                            ) {
                                event.preventDefault()
                                descriptionRef.current?.querySelector<HTMLElement>('[aria-label="Description"]')?.focus()
                            }
                        }}
                        maxLength={TITLE_MAX_LENGTH}
                        placeholder="Issue title"
                        aria-label="Issue title"
                        className="h-row bg-transparent font-medium text-fg-primary text-subtitle outline-none placeholder:text-fg-quaternary"
                    />
                    <div ref={descriptionRef} className="min-w-0">
                        <DocumentEditor
                            key={descriptionVersion}
                            {...descriptionEditor}
                            value={description}
                            onCommit={setDescription}
                            editable={!isSubmitting}
                            minHeight="7rem"
                            placeholder="Add description…"
                            aria-label="Description"
                        />
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                    <ProjectPicker
                        projects={projects}
                        value={projectId}
                        onChange={(next) => {
                            onProjectChange(next)
                            setParent(undefined)
                            setEpic(undefined)
                            change({ status_id: undefined, release_id: undefined, app_ids: [] })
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
                        agents={agents}
                        onChange={change}
                        open={openPicker}
                        onOpenChange={onPickerOpenChange}
                        trigger={(property, { status: current, assignee, delegate }) => {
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
                                return <Chip icon={<TypeIcon type={draft.type} />} label={TYPE_LABELS[draft.type]} />
                            if (property === "delegate")
                                return (
                                    <Chip
                                        icon={<Person person={delegate} size={AVATAR_SIZE} />}
                                        label={delegate?.name ?? "Delegate"}
                                    />
                                )
                            return (
                                <Chip
                                    icon={<Person person={assignee} size={AVATAR_SIZE} />}
                                    label={assignee?.name ?? "Assignee"}
                                />
                            )
                        }}
                    />
                    {parent && (
                        <PresetPill
                            icon={<CornerLeftUp />}
                            removeLabel="Remove parent"
                            onRemove={() => setParent(undefined)}
                        >
                            <span className="tabular">{parent.key}</span>
                        </PresetPill>
                    )}
                    {epic && (
                        <PresetPill
                            icon={<HueDot hue={epic.hue} />}
                            removeLabel="Remove epic"
                            onRemove={() => setEpic(undefined)}
                        >
                            <span className="max-w-40 truncate">{epic.title}</span>
                        </PresetPill>
                    )}
                    <LabelsChip
                        workspace={workspace}
                        labels={offered}
                        picked={pickedLabels}
                        onChange={(label_ids) => change({ label_ids })}
                        open={openPicker === "labels"}
                        onOpenChange={onPickerOpenChange("labels")}
                    />
                    <AppPicker
                        value={draft.app_ids}
                        apps={apps}
                        onChange={(app_ids) => change({ app_ids })}
                        open={openPicker === "apps"}
                        onOpenChange={onPickerOpenChange("apps")}
                    >
                        <Chip
                            icon={<Boxes className={pickedApps ? undefined : "text-fg-tertiary"} />}
                            label={pickedApps || "Apps"}
                        />
                    </AppPicker>
                    <ReleasePicker
                        value={draft.release_id}
                        releases={releases}
                        onChange={(release_id) => change({ release_id })}
                        open={openPicker === "release"}
                        onOpenChange={onPickerOpenChange("release")}
                    >
                        <Chip
                            icon={
                                release ? (
                                    <StatusIcon status={release.status} />
                                ) : (
                                    <Rocket className="text-fg-tertiary" />
                                )
                            }
                            label={
                                release
                                    ? releaseStatusLabel(release)
                                    : draft.release_id === null
                                      ? "No release"
                                      : "Release"
                            }
                        />
                    </ReleasePicker>
                </div>
            </div>
            {lateFix && <LateFixDialog {...lateFix} />}
        </DialogShell>
    )
}

type PresetPillProps = { icon: ReactNode; removeLabel: string; onRemove: () => void; children: ReactNode }

function PresetPill({ icon, removeLabel, onRemove, children }: PresetPillProps) {
    return (
        <Pill icon={icon} className="h-control rounded-lg bg-panel text-ui">
            {children}
            <button
                type="button"
                aria-label={removeLabel}
                onClick={onRemove}
                className="press-shrink grid size-4 max-md:-mr-2 max-md:size-touch place-items-center rounded text-fg-tertiary hover:text-fg-primary"
            >
                <X />
            </button>
        </Pill>
    )
}
