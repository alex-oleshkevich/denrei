import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { FieldServerError, submitApiForm, useApiForm } from "@denrei/kit/components/app/form"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Switch } from "@denrei/kit/components/ui/switch"
import { useStore } from "@tanstack/react-form"
import { useId, useRef } from "react"
import type { RunnerChoice } from "@/features/sessions"
import type { AgentSettings, Provider } from "./agents-data"

const DIALOG_WIDTH_PX = 480
const MAX_NAME_LENGTH = 64
const MAX_OPTION_LENGTH = 100

export type NewAgentDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    providers?: readonly Provider[]
    agent?: { name: string; settings?: AgentSettings; runner?: RunnerChoice | null }
    onCreate: (name: string, input: AgentSettings) => Promise<unknown>
}

export function NewAgentDialog({ open, onOpenChange, onCreate, providers, agent }: NewAgentDialogProps) {
    const codeId = useId()
    const settings = agent?.settings
    const form = useApiForm({
        defaultValues: {
            name: agent?.name ?? "",
            provider_id: settings?.provider_id ?? "",
            model: settings?.model ?? "",
            effort: settings?.effort ?? "",
            can_read_code: String(settings?.can_read_code ?? false),
        },
        submit: async ({ name, provider_id, model, effort, can_read_code }) => {
            await onCreate(name.trim(), {
                provider_id: provider_id || null,
                model: model.trim() || null,
                effort: effort.trim() || null,
                can_read_code: Boolean(provider_id) && can_read_code === "true",
            })
            close()
        },
    })
    const close = () => {
        form.reset()
        onOpenChange(false)
    }
    const isSubmitting = useStore(form.store, (state) => state.isSubmitting)
    const providerId = useStore(form.store, (state) => state.values.provider_id)
    const nameRef = useRef<HTMLInputElement>(null)

    return (
        <DialogShell
            open={open}
            onOpenChange={(next) => (next ? onOpenChange(true) : close())}
            title={agent ? `Edit ${agent.name}` : "New agent"}
            width={DIALOG_WIDTH_PX}
            onSubmit={() => submitApiForm(form)}
            primary={{ label: isSubmitting ? "Saving…" : agent ? "Save" : "Create agent", disabled: isSubmitting }}
            initialFocus={agent ? undefined : nameRef}
        >
            {!agent && (
                <form.AppField name="name">
                    {(field) => <field.TextField label="Name" maxLength={MAX_NAME_LENGTH} ref={nameRef} />}
                </form.AppField>
            )}
            {providers && (
                <>
                    {(!agent || settings?.provider_id) && (
                        <form.Field name="provider_id">
                            {(field) => (
                                <OptionSelect
                                    label="Agent type and provider"
                                    value={field.state.value}
                                    options={[
                                        ...(!agent ? [{ value: "", label: "Builder · Runner" }] : []),
                                        ...providers.map((provider) => ({
                                            value: provider.provider_id,
                                            label: `Assistant · ${provider.name}`,
                                        })),
                                    ]}
                                    onChange={(value) => {
                                        field.handleChange(value)
                                        form.setFieldValue("model", "")
                                        form.setFieldValue("effort", "")
                                        form.setFieldValue("can_read_code", "false")
                                    }}
                                />
                            )}
                        </form.Field>
                    )}
                    <FieldServerError form={form} name="provider_id" />
                    {!agent && !providers.length && (
                        <p className="text-ui text-fg-secondary">Add a provider in Agents to create an Assistant.</p>
                    )}
                    {(["model", "effort"] as const).map((name) => {
                        const label = name === "model" ? "Model" : "Effort"
                        const choices = name === "model" ? agent?.runner?.models : agent?.runner?.efforts
                        return (
                            <form.AppField key={name} name={name}>
                                {(field) => {
                                    const value = field.state.value
                                    if (choices?.length && (!value || choices.some((option) => option.id === value)))
                                        return (
                                            <>
                                                <OptionSelect
                                                    label={label}
                                                    value={value}
                                                    options={[
                                                        { value: "", label: `Default ${name}` },
                                                        ...choices.map((option) => ({
                                                            value: option.id,
                                                            label: option.name,
                                                        })),
                                                    ]}
                                                    onChange={(next) => field.handleChange(next)}
                                                />
                                                <FieldServerError form={form} name={name} />
                                            </>
                                        )
                                    return (
                                        <field.TextField
                                            label={label}
                                            required={name === "model" && Boolean(providerId)}
                                            maxLength={MAX_OPTION_LENGTH}
                                            placeholder={
                                                !providerId
                                                    ? "Runner default"
                                                    : name === "model"
                                                      ? "Model ID"
                                                      : "Model default"
                                            }
                                            description={
                                                name === "effort" && providerId
                                                    ? "For example, low, medium or high if supported by the model."
                                                    : undefined
                                            }
                                        />
                                    )
                                }}
                            </form.AppField>
                        )
                    })}
                    {providerId && (
                        <form.Field name="can_read_code">
                            {(field) => (
                                <label htmlFor={codeId} className="press-row flex items-center gap-2 text-ui">
                                    <Switch
                                        id={codeId}
                                        checked={field.state.value === "true"}
                                        onCheckedChange={(value) => field.handleChange(String(value))}
                                    />
                                    Allow sending project code to this provider
                                </label>
                            )}
                        </form.Field>
                    )}
                    <FieldServerError form={form} name="can_read_code" />
                </>
            )}
            <form.AppForm>
                <form.FormError />
            </form.AppForm>
        </DialogShell>
    )
}
