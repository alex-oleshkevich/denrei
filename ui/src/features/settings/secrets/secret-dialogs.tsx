import { TextField, type TextFieldProps } from "@denrei/kit/components/app/auth-fields"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { Checkbox, Field } from "@denrei/kit/components/app/settings/controls"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { FieldError } from "@denrei/kit/components/ui/field"
import { Textarea } from "@denrei/kit/components/ui/textarea"
import { type ReactNode, useRef, useState } from "react"
import { apiErrorMessage } from "@/lib/api"

const NAME_LIMIT = 100
const DESCRIPTION_LIMIT = 500
const PATTERN_LIMIT = 60

export type Provider = {
    id: string
    name: string
    kind: "vault" | "1password"
    url: string | null
}

export type Secret = {
    id: string
    name: string
    description: string
    provider_id: string | null
    scope: "project" | "exact" | "pattern" | "previews"
    environment_id: string | null
    pattern: string | null
    mode: "direct" | "proxy"
    hosts: string[]
    agent_ids: string[]
}

export type SecretOptions = {
    agents: readonly { user_id: string; name: string }[]
    environments: readonly { environment_id: string; name: string }[]
    providers: readonly Provider[]
}

const text = (data: FormData, field: string) => String(data.get(field) ?? "").trim()
const newValue = (data: FormData) => String(data.get("value") ?? "") || undefined

type FormDialogProps = {
    title: string
    name: Pick<TextFieldProps, "defaultValue" | "placeholder" | "pattern" | "hint">
    canSave?: boolean
    onSubmit: (data: FormData) => Promise<void>
    onClose: () => void
    children: ReactNode
}

function FormDialog({ title, name, canSave = true, onSubmit, onClose, children }: FormDialogProps) {
    const nameRef = useRef<HTMLInputElement>(null)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState("")

    const submit = async () => {
        const form = nameRef.current?.form
        if (!form || saving || !form.reportValidity()) return
        setSaving(true)
        setError("")
        try {
            await onSubmit(new FormData(form))
            onClose()
        } catch (failure) {
            setError(apiErrorMessage(failure))
            setSaving(false)
        }
    }

    return (
        <DialogShell
            open
            onOpenChange={(open) => {
                if (!open && !saving) onClose()
            }}
            title={title}
            onSubmit={() => void submit()}
            primary={{ label: saving ? "Saving…" : "Save", disabled: saving || !canSave }}
            initialFocus={nameRef}
        >
            <div className="flex flex-col gap-4">
                <TextField
                    ref={nameRef}
                    label="Name"
                    name="name"
                    maxLength={NAME_LIMIT}
                    required
                    autoComplete="off"
                    {...name}
                />
                {children}
                {error && <FieldError role="alert">{error}</FieldError>}
            </div>
        </DialogShell>
    )
}

export type ProviderInput = Omit<Provider, "id"> & { credentials?: string }

export type ProviderDialogProps = {
    provider?: Provider
    onSave: (input: ProviderInput) => Promise<void>
    onClose: () => void
}

export function ProviderDialog({ provider, onSave, onClose }: ProviderDialogProps) {
    const [kind, setKind] = useState<Provider["kind"]>(provider?.kind ?? "vault")

    return (
        <FormDialog
            title={provider ? "Edit secret provider" : "Add secret provider"}
            name={{ defaultValue: provider?.name, placeholder: "Team vault" }}
            onClose={onClose}
            onSubmit={(data) =>
                onSave({
                    name: text(data, "name"),
                    kind,
                    url: kind === "vault" ? text(data, "url") : null,
                    credentials: newValue(data),
                })
            }
        >
            <Field group label="Provider">
                <OptionSelect
                    label="Provider"
                    value={kind}
                    onChange={setKind}
                    disabled={!!provider}
                    options={[
                        { value: "vault", label: "HashiCorp Vault" },
                        { value: "1password", label: "1Password" },
                    ]}
                />
            </Field>
            {kind === "vault" && (
                <TextField
                    label="Vault URL"
                    name="url"
                    type="url"
                    hint={provider ? "Enter a new token if you change the URL." : undefined}
                    placeholder="https://vault.example.com"
                    defaultValue={provider?.url ?? ""}
                    required
                />
            )}
            <TextField
                label={kind === "vault" ? "Vault token" : "Service account token"}
                name="value"
                type="password"
                autoComplete="new-password"
                required={!provider}
                placeholder={provider ? "Leave blank to keep the current token" : undefined}
            />
        </FormDialog>
    )
}

export type SecretInput = Omit<Secret, "id"> & { source?: string }

export type SecretDialogProps = {
    options: SecretOptions
    secret?: Secret
    onSave: (input: SecretInput) => Promise<void>
    onClose: () => void
}

export function SecretDialog({ options, secret, onSave, onClose }: SecretDialogProps) {
    const [scope, setScope] = useState<Secret["scope"]>(secret?.scope ?? "project")
    const [mode, setMode] = useState<Secret["mode"]>(secret?.mode ?? "proxy")
    const [providerId, setProviderId] = useState(secret?.provider_id ?? "")
    const [environmentId, setEnvironmentId] = useState(secret?.environment_id ?? "")
    const [agentIds, setAgentIds] = useState(secret?.agent_ids ?? [])
    const source = options.providers.find((item) => item.id === providerId)
    const retain = secret && (secret.provider_id ?? "") === providerId
    const reference = source?.kind === "vault" ? "mount/path#field" : "op://Vault/Item/Field"

    return (
        <FormDialog
            title={secret ? "Edit secret" : "Add secret"}
            name={{
                defaultValue: secret?.name,
                placeholder: "GITHUB_TOKEN",
                pattern: "[A-Za-z0-9_]+",
                hint: "Use letters, digits and underscores.",
            }}
            canSave={scope !== "exact" || !!environmentId}
            onClose={onClose}
            onSubmit={(data) =>
                onSave({
                    name: text(data, "name"),
                    description: text(data, "description"),
                    mode,
                    scope,
                    provider_id: providerId || null,
                    source: newValue(data),
                    environment_id: scope === "exact" ? environmentId : null,
                    pattern: scope === "pattern" ? text(data, "pattern") : null,
                    hosts:
                        mode === "proxy"
                            ? text(data, "hosts")
                                  .split(/[\s,]+/)
                                  .filter(Boolean)
                            : [],
                    agent_ids: agentIds,
                })
            }
        >
            <TextField
                label="Description"
                name="description"
                maxLength={DESCRIPTION_LIMIT}
                defaultValue={secret?.description}
                placeholder="What agents can use this for"
            />
            <Field group label="Environment">
                <OptionSelect
                    label="Environment scope"
                    value={scope}
                    onChange={setScope}
                    options={[
                        { value: "project", label: "Project only" },
                        { value: "exact", label: "One environment" },
                        { value: "pattern", label: "Name pattern" },
                        { value: "previews", label: "All previews" },
                    ]}
                />
                {scope === "exact" && (
                    <OptionSelect
                        label="Environment"
                        value={environmentId}
                        onChange={setEnvironmentId}
                        options={[
                            {
                                value: "",
                                label: options.environments.length
                                    ? "Select an environment"
                                    : "No environments available",
                            },
                            ...options.environments.map((item) => ({
                                label: item.name,
                                value: item.environment_id,
                            })),
                        ]}
                    />
                )}
                {scope === "pattern" && (
                    <TextField
                        label="Name pattern"
                        name="pattern"
                        maxLength={PATTERN_LIMIT}
                        required
                        placeholder="preview-*"
                        defaultValue={secret?.pattern ?? ""}
                        hint="Use * to match any part of a name."
                    />
                )}
                {(scope === "pattern" || scope === "previews") && (
                    <p className="text-meta text-fg-tertiary">
                        Use test credentials only. Preview code may come from untrusted pull requests.
                    </p>
                )}
            </Field>
            <Field group label="Source">
                <OptionSelect
                    label="Source"
                    value={providerId}
                    onChange={setProviderId}
                    options={[
                        { value: "", label: "Built-in" },
                        ...options.providers.map((item) => ({ label: item.name, value: item.id })),
                    ]}
                />
            </Field>
            {source ? (
                <TextField
                    key={providerId}
                    name="value"
                    label="Secret reference"
                    autoComplete="off"
                    spellCheck={false}
                    required={!retain}
                    placeholder={retain ? "Leave blank to keep the current reference" : undefined}
                    hint={`Use ${reference}.${scope === "exact" || scope === "pattern" ? " Use {environment} in the path for the environment name." : ""}`}
                />
            ) : (
                <Field label="Secret value">
                    <Textarea
                        name="value"
                        autoComplete="off"
                        spellCheck={false}
                        required={!retain}
                        placeholder={retain ? "Leave blank to keep the current value" : undefined}
                    />
                </Field>
            )}
            <Field group label="Delivery">
                <OptionSelect
                    label="Delivery"
                    value={mode}
                    onChange={setMode}
                    options={[
                        { value: "proxy", label: "Proxy" },
                        { value: "direct", label: "Direct" },
                    ]}
                />
                {mode === "proxy" ? (
                    <TextField
                        label="Allowed HTTPS hosts"
                        name="hosts"
                        placeholder="api.github.com"
                        required
                        defaultValue={secret?.hosts.join(", ")}
                        hint="Separate hostnames with commas. The agent gets a placeholder."
                    />
                ) : (
                    <p className="text-meta text-fg-tertiary">
                        The agent receives the actual secret and can share it with the model.
                    </p>
                )}
            </Field>
            <Field
                group
                label="Agent access"
                hint={
                    agentIds.length
                        ? "An owner or admin must connect the runner of each agent."
                        : "No agents can use this secret."
                }
            >
                {options.agents.map((agent) => (
                    // biome-ignore lint/a11y/noLabelWithoutControl: Base UI renders the control inside the label
                    <label
                        key={agent.user_id}
                        className="press-row flex min-h-item items-center gap-2 text-fg-primary text-ui max-md:text-row"
                    >
                        <Checkbox
                            label={agent.name}
                            checked={agentIds.includes(agent.user_id)}
                            onChange={(checked) =>
                                setAgentIds((ids) =>
                                    checked ? [...ids, agent.user_id] : ids.filter((id) => id !== agent.user_id),
                                )
                            }
                        />
                        <span className="wrap-anywhere min-w-0">{agent.name}</span>
                    </label>
                ))}
            </Field>
        </FormDialog>
    )
}
