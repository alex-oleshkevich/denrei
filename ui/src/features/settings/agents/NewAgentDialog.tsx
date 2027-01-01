import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { FieldServerError, submitApiForm, useApiForm } from "@denrei/kit/components/app/form"
import { Field } from "@denrei/kit/components/app/settings/controls"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Switch } from "@denrei/kit/components/ui/switch"
import { useStore } from "@tanstack/react-form"
import { useQuery } from "@tanstack/react-query"
import { useId, useRef } from "react"
import type { RunnerChoice } from "@/features/sessions"
import type { AgentSettings, Provider, ProviderModels } from "./agents-data"

const DIALOG_WIDTH_PX = 480
const MAX_NAME_LENGTH = 64
const MAX_OPTION_LENGTH = 100
const ASSISTANT_EFFORTS = [
    { value: "", label: "Model default" },
    ...["low", "medium", "high"].map((id) => ({ value: id, label: id, keywords: [id] })),
]

export type NewAgentDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    providers?: readonly Provider[]
    providerModels: ProviderModels
    agent?: { name: string; settings?: AgentSettings; runner?: RunnerChoice | null }
    onCreate: (name: string, input: AgentSettings) => Promise<unknown>
}

type ModelFieldProps = {
    providerId: string
    providerModels: ProviderModels
    runnerModels?: RunnerChoice["models"]
    value: string
    onChange: (model: string) => void
}

// An empty provider id means a runner agent, whose models come from the runner.
function ModelField({ providerId, providerModels, runnerModels = [], value, onChange }: ModelFieldProps) {
    const models = useQuery({ ...providerModels(providerId), enabled: providerId !== "" })
    const choices = providerId ? (models.data ?? []) : runnerModels
    const options = [
        ...(providerId ? [] : [{ value: "", label: "Default model" }]),
        ...choices.map((model) => ({ value: model.id, label: model.name, keywords: [model.id] })),
    ]
    const providerEmptyText = models.isError
        ? "Could not load models. Type a model ID."
        : models.isPending
          ? "Loading models…"
          : "No models. Type a model ID."

    return (
        <OptionSelect
            label="Model"
            value={value}
            options={options}
            onChange={onChange}
            allowCustom
            placeholder="Choose a model"
            emptyText={providerId ? providerEmptyText : undefined}
            maxLength={MAX_OPTION_LENGTH}
            className="w-full"
        />
    )
}

export function NewAgentDialog({
    open,
    onOpenChange,
    onCreate,
    providers,
    providerModels,
    agent,
}: NewAgentDialogProps) {
    const codeId = useId()
    const settings = agent?.settings
    const form = useApiForm({
        defaultValues: {
            name: agent?.name ?? "",
            provider_id: settings?.provider_id ?? "",
            model: settings?.model ?? "",
            effort: settings?.effort ?? "",
            can_read_code: String(settings?.can_read_code ?? false),
            // Only the switch names a recipient, so a save from a stale dialog cannot restore withdrawn access.
            code_provider_id: "",
            code_base_url: settings?.code_base_url ?? "",
        },
        submit: async ({ name, provider_id, model, effort, can_read_code, code_provider_id, code_base_url }) => {
            await onCreate(name.trim(), {
                provider_id: provider_id || null,
                model: model.trim() || null,
                effort: effort.trim() || null,
                can_read_code: Boolean(provider_id) && can_read_code === "true",
                code_provider_id: code_provider_id || null,
                code_base_url: code_base_url || null,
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
                    <Field group label="Model">
                        <form.Field name="model">
                            {(field) => (
                                <ModelField
                                    providerId={providerId}
                                    providerModels={providerModels}
                                    runnerModels={agent?.runner?.models}
                                    value={field.state.value}
                                    onChange={field.handleChange}
                                />
                            )}
                        </form.Field>
                        <FieldServerError form={form} name="model" />
                    </Field>
                    <form.AppField name="effort">
                        {(field) => {
                            const value = field.state.value
                            if (providerId)
                                return (
                                    <Field group label="Effort">
                                        <OptionSelect
                                            label="Effort"
                                            value={value}
                                            options={ASSISTANT_EFFORTS}
                                            onChange={field.handleChange}
                                            allowCustom
                                            placeholder="Model default"
                                            maxLength={MAX_OPTION_LENGTH}
                                            className="w-full"
                                        />
                                        <FieldServerError form={form} name="effort" />
                                    </Field>
                                )
                            const choices = agent?.runner?.efforts
                            if (choices?.length && (!value || choices.some((option) => option.id === value)))
                                return (
                                    <>
                                        <OptionSelect
                                            label="Effort"
                                            value={value}
                                            options={[
                                                { value: "", label: "Default effort" },
                                                ...choices.map((option) => ({ value: option.id, label: option.name })),
                                            ]}
                                            onChange={(next) => field.handleChange(next)}
                                        />
                                        <FieldServerError form={form} name="effort" />
                                    </>
                                )
                            return (
                                <field.TextField
                                    label="Effort"
                                    required={false}
                                    maxLength={MAX_OPTION_LENGTH}
                                    placeholder="Runner default"
                                />
                            )
                        }}
                    </form.AppField>
                    {providerId && (
                        <form.Field name="can_read_code">
                            {(field) => {
                                const provider = providers.find((item) => item.provider_id === providerId)
                                const isAllowed = field.state.value === "true"
                                // Turned on, the switch keeps naming the address it was given for.
                                const address = isAllowed ? form.getFieldValue("code_base_url") : provider?.base_url
                                return (
                                    <label htmlFor={codeId} className="press-row flex items-center gap-2 text-ui">
                                        <Switch
                                            id={codeId}
                                            checked={isAllowed}
                                            onCheckedChange={(value) => {
                                                form.setFieldValue("code_provider_id", providerId)
                                                form.setFieldValue("code_base_url", provider?.base_url ?? "")
                                                field.handleChange(String(value))
                                            }}
                                        />
                                        <span className="min-w-0">
                                            Allow sending project code to this provider
                                            {address && (
                                                <span className="block break-all text-fg-secondary">{address}</span>
                                            )}
                                        </span>
                                    </label>
                                )
                            }}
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
