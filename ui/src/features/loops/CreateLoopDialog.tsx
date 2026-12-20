import { DocumentEditor } from "@denrei/editor"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { type ApiFormInitialState, submitApiForm, useApiForm } from "@denrei/kit/components/app/form"
import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Person } from "@denrei/kit/components/app/people"
import { type PersonOption, PersonPicker, RecurrencePicker } from "@denrei/kit/components/app/pickers"
import { Chip } from "@denrei/kit/components/app/pills"
import { Field } from "@denrei/kit/components/app/settings/controls"
import { Textarea } from "@denrei/kit/components/ui/textarea"
import { toast } from "@denrei/kit/components/ui/toast"
import { describeRecurrence, fromRRule, toRRule } from "@denrei/kit/lib/recurrence"
import { useAfterPaint } from "@denrei/kit/lib/use-after-paint"
import { useStore } from "@tanstack/react-form"
import { Repeat2 } from "lucide-react"
import { type KeyboardEvent, memo, useEffect, useRef } from "react"
import { type ProjectData, ProjectPicker } from "@/features/projects"
import { type AgentChoice, type AgentsState, agentPerson } from "@/features/sessions"
import type { LoopInput, LoopView, PreviewRequest } from "./loops-data"
import { RunsAsPicker, runsAsHint, runsAsName } from "./RunsAsPicker"

const DIALOG_WIDTH_PX = 640
const MAX_TITLE_LENGTH = 256
const AVATAR_SIZE = 16

export type LoopDraft = {
    title: string
    description: string
    instructions: string
    agent_id: string
    project_id: string
    owner_id: string
    recurrence: string
    starts_on: string
}

export type CreateLoopDialogProps = {
    workspace: string
    timeZone: string
    defaults: LoopDraft
    agents: readonly AgentChoice[]
    agentsState: AgentsState
    onRetryAgents: () => void
    projects: readonly ProjectData[]
    people: readonly PersonOption[]
    canChangeOwner: boolean
    upcomingRuns?: Date[]
    previewError?: string
    onPreview: (request?: PreviewRequest) => void
    onCreate: (input: LoopInput) => Promise<LoopView>
    onOpenLoop: (loop_id: string) => void
    onOpenChange: (open: boolean) => void
    initialState?: ApiFormInitialState
}

type InstructionsEditorProps = { value: string; onCommit: (instructions: string) => void }

const InstructionsEditor = memo(function InstructionsEditor({ value, onCommit }: InstructionsEditorProps) {
    const isReady = useAfterPaint()
    if (!isReady) return <div className="min-h-24" />

    return (
        <DocumentEditor
            value={value}
            onCommit={onCommit}
            handles={false}
            minHeight="6rem"
            placeholder="Tell the agent what to do on each run…"
            aria-label="Instructions"
        />
    )
})

export function CreateLoopDialog({
    workspace,
    timeZone,
    defaults,
    agents,
    agentsState,
    onRetryAgents,
    projects,
    people,
    canChangeOwner,
    upcomingRuns,
    previewError,
    onPreview,
    onCreate,
    onOpenLoop,
    onOpenChange,
    initialState,
}: CreateLoopDialogProps) {
    const titleRef = useRef<HTMLInputElement>(null)
    const form = useApiForm<LoopDraft>({
        defaultValues: defaults,
        submit: async ({ title, description, agent_id, project_id, ...rest }) => {
            const loop = await onCreate({
                ...rest,
                title: title.trim(),
                description: description.trim() || null,
                agent_id: agent_id || null,
                project_id: project_id || null,
            })
            toast.add({
                title: "Created loop",
                description: loop.title,
                type: "success",
                actionProps: { children: "Open", onClick: () => onOpenLoop(loop.loop_id) },
            })
            onOpenChange(false)
        },
        initialState,
    })
    const isSubmitting = useStore(form.store, (state) => state.isSubmitting)
    const hasTitle = useStore(form.store, (state) => state.values.title.trim().length > 0)
    const agentId = useStore(form.store, (state) => state.values.agent_id)
    const projectId = useStore(form.store, (state) => state.values.project_id)
    const project = projects.find((candidate) => candidate.project_id === projectId)
    const agentName = runsAsName(agents, agentsState, agentId)
    const hint = runsAsHint(workspace, agentsState, onRetryAgents, agents, agentId)

    // Agents and the workspace time zone load after the dialog opens; a field the user has not set takes them then.
    useEffect(() => {
        for (const name of ["agent_id", "starts_on"] as const) {
            if (!form.getFieldMeta(name)?.isTouched) form.setFieldValue(name, defaults[name], { dontUpdateMeta: true })
        }
    }, [form, defaults])

    const submit = () => {
        if (hasTitle && !form.state.isSubmitting) submitApiForm(form)
    }
    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing) return
        event.preventDefault()
        // The instructions editor commits its last keystrokes on blur.
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
        submit()
    }

    return (
        <DialogShell
            open
            onOpenChange={(open) => !isSubmitting && onOpenChange(open)}
            crumb={project?.name}
            title="New loop"
            width={DIALOG_WIDTH_PX}
            initialFocus={titleRef}
            onSubmit={submit}
            primary={{ label: isSubmitting ? "Creating…" : "Create loop", disabled: !hasTitle || isSubmitting }}
        >
            {/* biome-ignore lint/a11y/noStaticElementInteractions: Cmd+Enter submits from any field of the form */}
            <div onKeyDown={onKeyDown} className="flex flex-col gap-4">
                <form.AppForm>
                    <form.AppField name="title">
                        {(field) => <field.TextField label="Title" maxLength={MAX_TITLE_LENGTH} ref={titleRef} />}
                    </form.AppField>
                    <form.AppField name="description">
                        {(field) => (
                            <>
                                <Textarea
                                    value={field.state.value}
                                    onChange={(event) => field.handleChange(event.target.value)}
                                    readOnly={isSubmitting}
                                    placeholder="What is this loop for?"
                                    aria-label="Description"
                                    className="min-h-16 border-0 bg-transparent px-0 text-ui focus-visible:ring-0 dark:bg-transparent"
                                />
                                <form.FieldServerError name="description" />
                            </>
                        )}
                    </form.AppField>
                    <form.AppField name="instructions">
                        {(field) => (
                            <Field label="Instructions" group>
                                <InstructionsEditor value={field.state.value} onCommit={field.handleChange} />
                                <form.FieldServerError name="instructions" />
                            </Field>
                        )}
                    </form.AppField>
                    <div className="flex flex-wrap items-center gap-1.5">
                        <form.AppField name="agent_id">
                            {(field) => (
                                <RunsAsPicker agents={agents} value={field.state.value} onChange={field.handleChange}>
                                    <Chip
                                        icon={
                                            <Person
                                                person={agentName ? agentPerson(agentId, agentName) : undefined}
                                                size={AVATAR_SIZE}
                                            />
                                        }
                                        label={agentName ?? "Runs as"}
                                        aria-label={agentName && `Runs as: ${agentName}`}
                                    />
                                </RunsAsPicker>
                            )}
                        </form.AppField>
                        <form.AppField name="project_id">
                            {(field) => (
                                <ProjectPicker
                                    projects={projects}
                                    noneLabel="No project"
                                    value={field.state.value}
                                    onChange={field.handleChange}
                                >
                                    <Chip
                                        icon={project && <InitialMark name={project.name} hue={project.hue} />}
                                        label={project?.name ?? "Project"}
                                    />
                                </ProjectPicker>
                            )}
                        </form.AppField>
                        <form.AppField name="owner_id">
                            {(field) => {
                                const owner = people.find((person) => person.id === field.state.value)
                                const ownerChip = (
                                    <Chip
                                        icon={<Person person={owner} size={AVATAR_SIZE} />}
                                        label={owner?.name ?? "Owner"}
                                        aria-label={owner && `Owner: ${owner.name}`}
                                        disabled={!canChangeOwner}
                                    />
                                )
                                if (!canChangeOwner) return ownerChip
                                return (
                                    <PersonPicker
                                        value={field.state.value}
                                        people={people}
                                        noneLabel={null}
                                        placeholder="Change owner…"
                                        hotkey=""
                                        onChange={(owner_id) => owner_id && field.handleChange(owner_id)}
                                    >
                                        {ownerChip}
                                    </PersonPicker>
                                )
                            }}
                        </form.AppField>
                        <form.AppField name="recurrence">
                            {(recurrenceField) => (
                                <form.AppField name="starts_on">
                                    {(startsOnField) => {
                                        const recurrence = fromRRule(recurrenceField.state.value)
                                        return (
                                            <RecurrencePicker
                                                value={recurrence}
                                                startsOn={startsOnField.state.value}
                                                onChange={(next, starts_on) => {
                                                    recurrenceField.handleChange(toRRule(next))
                                                    startsOnField.handleChange(starts_on)
                                                }}
                                                upcomingRuns={upcomingRuns}
                                                previewError={previewError}
                                                onPreview={(draft) =>
                                                    onPreview(
                                                        draft && {
                                                            recurrence: toRRule(draft.value),
                                                            starts_on: draft.startsOn,
                                                        },
                                                    )
                                                }
                                                timeZone={timeZone}
                                            >
                                                <Chip icon={<Repeat2 />} label={describeRecurrence(recurrence)} />
                                            </RecurrencePicker>
                                        )
                                    }}
                                </form.AppField>
                            )}
                        </form.AppField>
                    </div>
                    {hint && <p className="text-fg-tertiary text-meta">{hint}</p>}
                    <form.FieldServerError name="agent_id" />
                    <form.FieldServerError name="project_id" />
                    <form.FieldServerError name="owner_id" />
                    <form.FieldServerError name="recurrence" />
                    <form.FieldServerError name="starts_on" />
                    <form.FormError />
                </form.AppForm>
            </div>
        </DialogShell>
    )
}
