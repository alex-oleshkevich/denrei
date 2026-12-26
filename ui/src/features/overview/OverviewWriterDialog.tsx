import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { FieldServerError, submitApiForm, useApiForm } from "@denrei/kit/components/app/form"
import { Person } from "@denrei/kit/components/app/people"
import { Chip } from "@denrei/kit/components/app/pills"
import { Field } from "@denrei/kit/components/app/settings/controls"
import { Textarea } from "@denrei/kit/components/ui/textarea"
import { describeRecurrence, fromRRule } from "@denrei/kit/lib/recurrence"
import { useStore } from "@tanstack/react-form"
import { Repeat2 } from "lucide-react"
import { LoopRepeatPicker, RunsAsPicker, runsAsHint, runsAsName, useLateDefaults } from "@/features/loops"
import { type AgentChoice, type AgentsState, agentPerson } from "@/features/sessions"
import type { OverviewWriter } from "./overview-data"

const DIALOG_WIDTH_PX = 560
const AVATAR_SIZE = 16

export type OverviewWriterDialogProps = {
    workspace: string
    timeZone?: string
    defaults: OverviewWriter
    isFirst: boolean
    isWorkspace: boolean
    agents: readonly AgentChoice[]
    agentsState: AgentsState
    onRetryAgents: () => void
    onSave: (writer: OverviewWriter) => Promise<unknown>
    onOpenChange: (open: boolean) => void
}

export function OverviewWriterDialog({
    workspace,
    timeZone,
    defaults,
    isFirst,
    isWorkspace,
    agents,
    agentsState,
    onRetryAgents,
    onSave,
    onOpenChange,
}: OverviewWriterDialogProps) {
    const form = useApiForm<OverviewWriter>({
        defaultValues: defaults,
        submit: async (writer) => {
            await onSave(writer)
            onOpenChange(false)
        },
    })
    const isSubmitting = useStore(form.store, (state) => state.isSubmitting)
    const agentId = useStore(form.store, (state) => state.values.agent_id)
    const agentName = runsAsName(agents, agentsState, agentId)
    const hint = runsAsHint(agentsState, onRetryAgents, agents, agentId)
    useLateDefaults(form, defaults)
    const saveLabel = isFirst ? "Save and write the first page" : "Save"

    return (
        <DialogShell
            open
            onOpenChange={(open) => !isSubmitting && onOpenChange(open)}
            title="Who writes this page"
            width={DIALOG_WIDTH_PX}
            onSubmit={() => submitApiForm(form)}
            primary={{ label: isSubmitting ? "Saving…" : saveLabel, disabled: isSubmitting }}
        >
            <form.AppForm>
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
                                    label={agentName ?? "Agent"}
                                    aria-label={agentName && `Agent: ${agentName}`}
                                />
                            </RunsAsPicker>
                        )}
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
                {isWorkspace && (
                    <p className="text-fg-tertiary text-meta">
                        This agent also writes a page for every project without its own agent.
                    </p>
                )}
                <form.AppField name="instructions">
                    {(field) => (
                        <Field label="What to write about">
                            <Textarea
                                value={field.state.value}
                                onChange={(event) => field.handleChange(event.target.value)}
                                className="max-h-80"
                            />
                        </Field>
                    )}
                </form.AppField>
                <FieldServerError form={form} name="agent_id" />
                <FieldServerError form={form} name="recurrence" />
                <FieldServerError form={form} name="starts_on" />
                <FieldServerError form={form} name="instructions" />
                <form.FormError />
            </form.AppForm>
        </DialogShell>
    )
}
