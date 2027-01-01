import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { FieldServerError, submitApiForm, useApiForm } from "@denrei/kit/components/app/form"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { useStore } from "@tanstack/react-form"
import type { Provider, ProviderInput } from "./agents-data"

const MAX_NAME = 64
const MAX_URL = 2048
const MAX_KEY = 4096
const KINDS = [
    { value: "openai", label: "OpenAI" },
    { value: "anthropic", label: "Anthropic" },
    { value: "openrouter", label: "OpenRouter" },
    { value: "openai_compatible", label: "OpenAI-compatible" },
    { value: "anthropic_compatible", label: "Anthropic-compatible" },
]

type ProviderDialogProps = {
    onClose: () => void
    onSave: (input: ProviderInput) => Promise<unknown>
    provider?: Provider
}

export function ProviderDialog({ onClose, onSave, provider }: ProviderDialogProps) {
    const form = useApiForm({
        defaultValues: {
            name: provider?.name ?? "",
            kind: provider?.kind ?? "openai",
            base_url: provider?.base_url ?? "",
            api_key: "",
        },
        submit: async ({ name, kind, base_url, api_key }) => {
            await onSave({
                name: name.trim(),
                kind,
                base_url: kind.endsWith("_compatible") ? base_url.trim() : undefined,
                api_key: api_key.trim(),
            })
            onClose()
        },
    })
    const isSubmitting = useStore(form.store, (state) => state.isSubmitting)
    const isCompatible = useStore(form.store, (state) => state.values.kind.endsWith("_compatible"))
    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            title={provider ? `Edit ${provider.name}` : "Add provider"}
            onSubmit={() => submitApiForm(form)}
            primary={{ label: provider ? "Save" : "Add provider", disabled: isSubmitting }}
        >
            <form.AppField name="name">
                {(field) => <field.TextField label="Name" maxLength={MAX_NAME} />}
            </form.AppField>
            {!provider && (
                <>
                    <form.Field name="kind">
                        {(field) => (
                            <OptionSelect
                                label="Provider"
                                options={KINDS}
                                value={field.state.value}
                                onChange={(value) => {
                                    field.handleChange(value)
                                    form.setFieldValue("api_key", "")
                                    form.setFieldValue("base_url", "")
                                }}
                            />
                        )}
                    </form.Field>
                    <FieldServerError form={form} name="kind" />
                </>
            )}
            {isCompatible && (
                <form.AppField name="base_url">
                    {(field) => (
                        <field.TextField
                            label="Base URL"
                            type="url"
                            maxLength={MAX_URL}
                            description={
                                provider ? "A new address turns off code access for its Assistants." : undefined
                            }
                        />
                    )}
                </form.AppField>
            )}
            <form.AppField name="api_key">
                {(field) => (
                    <field.TextField
                        label="API key"
                        type="password"
                        autoComplete="new-password"
                        maxLength={MAX_KEY}
                        required={!provider}
                        description={provider ? "Leave empty to keep the saved key." : undefined}
                    />
                )}
            </form.AppField>
            <form.AppForm>
                <form.FormError />
            </form.AppForm>
        </DialogShell>
    )
}
