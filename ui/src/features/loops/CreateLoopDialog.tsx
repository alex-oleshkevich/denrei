import { DocumentEditor } from "@denrei/editor"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { FieldServerError, submitApiForm, useApiForm } from "@denrei/kit/components/app/form"
import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Person } from "@denrei/kit/components/app/people"
import { type PersonOption, PersonPicker } from "@denrei/kit/components/app/pickers"
import { Chip } from "@denrei/kit/components/app/pills"
import { Field } from "@denrei/kit/components/app/settings/controls"
import { toast } from "@denrei/kit/components/ui/toast"
import { describeRecurrence, fromRRule } from "@denrei/kit/lib/recurrence"
import { useAfterPaint } from "@denrei/kit/lib/use-after-paint"
import { useStore } from "@tanstack/react-form"
import { Repeat2 } from "lucide-react"
import { memo, useEffect, useRef } from "react"
import { type ProjectData, ProjectPicker } from "@/features/projects"
import { type AgentChoice, type AgentsState, agentPerson } from "@/features/sessions"
import { saveFocusedField } from "@/lib/save-focused-field"
import { LoopRepeatPicker } from "./LoopRepeatPicker"
import type { LoopChange, LoopView } from "./loops-data"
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
    timeZone?: string
    defaults: LoopDraft
    agents: readonly AgentChoice[]
    agentsState: AgentsState
    onRetryAgents: () => void
    projects: readonly ProjectData[]
    people: readonly PersonOption[]
    canChangeOwner: boolean
    onCreate: (input: LoopChange) => Promise<LoopView>
    onOpenLoop: (loop_id: string) => void
    onOpenChange: (open: boolean) => void
}

type DeferredEditorProps = { value: string; onCommit: (text: string) => void; placeholder: string; label: string }

// The editors mount after the first paint, so the dialog opens within its frame budget.
const DeferredEditor = memo(function DeferredEditor({ value, onCommit, placeholder, label }: DeferredEditorProps) {
    const isReady = useAfterPaint()
    if (!isReady) return <div className="min-h-24" />

    return (
        <DocumentEditor
            value={value}
            onCommit={onCommit}
            handles={false}
            minHeight="6rem"
            placeholder={placeholder}
            aria-label={label}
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
    onCreate,
    onOpenLoop,
    onOpenChange,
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
    })
    const isSubmitting = useStore(form.store, (state) => state.isSubmitting)
    const agentId = useStore(form.store, (state) => state.values.agent_id)
    const projectId = useStore(form.store, (state) => state.values.project_id)
    const project = projects.find((candidate) => candidate.project_id === projectId)
    const agentName = runsAsName(agents, agentsState, agentId)
    const hint = runsAsHint(agentsState, onRetryAgents, agents, agentId)

    useLateDefaults(form, defaults)

    return (
        <DialogShell
            open
            onOpenChange={(open) => !isSubmitting && onOpenChange(open)}
            crumb={project?.name}
            title="New loop"
            width={DIALOG_WIDTH_PX}
            initialFocus={titleRef}
            onSubmit={() => {
                saveFocusedField()
                submitApiForm(form)
            }}
            primary={{ label: isSubmitting ? "Creating…" : "Create loop", disabled: isSubmitting }}
        >
            <form.AppForm>
                <form.AppField name="title">
                    {(field) => (
                        <field.TextField label="Title" required={false} maxLength={MAX_TITLE_LENGTH} ref={titleRef} />
                    )}
                </form.AppField>
                <form.AppField name="description">
                    {(field) => (
                        <div className="flex flex-col gap-4">
                            <DeferredEditor
                                value={field.state.value}
                                onCommit={field.handleChange}
                                placeholder="What is this loop for?"
                                label="Description"
                            />
                            <FieldServerError form={form} name="description" />
                        </div>
                    )}
                </form.AppField>
                <form.AppField name="instructions">
                    {(field) => (
                        <Field label="Instructions" group>
                            <DeferredEditor
                                value={field.state.value}
                                onCommit={field.handleChange}
                                placeholder="Tell the agent what to do on each run…"
                                label="Instructions"
                            />
                            <FieldServerError form={form} name="instructions" />
                        </Field>
                    )}
                </form.AppField>
                <div className="flex flex-wrap items-center gap-controls-1.5">
                    <form.AppField name="agent_id">
                        {(field) => (
                            <RunsAsPicker
                                agents={agents}
                                value={field.state.value}
                                title="Runs as"
                                onChange={field.handleChange}
                            >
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
                                    title="Owner"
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
                                {(startsOnField) => (
                                    <LoopRepeatPicker
                                        workspace={workspace}
                                        timeZone={timeZone}
                                        recurrence={recurrenceField.state.value}
                                        startsOn={startsOnField.state.value}
                                        onChange={({ recurrence, starts_on }) => {
                                            recurrenceField.handleChange(recurrence)
                                            startsOnField.handleChange(starts_on)
                                        }}
                                    >
                                        <Chip
                                            disabled={!timeZone}
                                            icon={<Repeat2 />}
                                            label={describeRecurrence(fromRRule(recurrenceField.state.value))}
                                        />
                                    </LoopRepeatPicker>
                                )}
                            </form.AppField>
                        )}
                    </form.AppField>
                </div>
                {hint && <p className="text-fg-tertiary text-meta">{hint}</p>}
                <FieldServerError form={form} name="agent_id" />
                <FieldServerError form={form} name="project_id" />
                <FieldServerError form={form} name="owner_id" />
                <FieldServerError form={form} name="recurrence" />
                <FieldServerError form={form} name="starts_on" />
                <form.FormError />
            </form.AppForm>
        </DialogShell>
    )
}

type LateDefault = "agent_id" | "starts_on"

type LateDefaultsForm = {
    getFieldMeta(name: LateDefault): { isTouched: boolean } | undefined
    setFieldValue(name: LateDefault, value: string, options: { dontUpdateMeta: boolean; dontValidate: boolean }): void
}

// Agents and the workspace time zone load after the dialog opens; a field the user has not set takes them then.
// Validating a field marks it touched, so this write skips it.
export function useLateDefaults(form: LateDefaultsForm, defaults: Record<LateDefault, string>) {
    useEffect(() => {
        for (const name of ["agent_id", "starts_on"] as const) {
            if (!form.getFieldMeta(name)?.isTouched)
                form.setFieldValue(name, defaults[name], { dontUpdateMeta: true, dontValidate: true })
        }
    }, [form, defaults])
}
