import { TextField } from "@denrei/kit/components/app/auth-fields"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { Field } from "@denrei/kit/components/app/settings/controls"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Button } from "@denrei/kit/components/ui/button"
import { FieldError } from "@denrei/kit/components/ui/field"
import { Input } from "@denrei/kit/components/ui/input"
import { Plus, Trash2 } from "lucide-react"
import { useId, useState } from "react"
import type { McpAuthKind, McpHeaderInput } from "./mcp-data"

const DIALOG_WIDTH_PX = 480
const MAX_HEADERS = 20
const MAX_HEADER_VALUE_LENGTH = 4096
const HANDLE_PATTERN = /^[a-z][a-z0-9-]{0,19}$/
const RESERVED_HEADERS = new Set([
    "host",
    "accept",
    "content-length",
    "transfer-encoding",
    "cookie",
    "mcp-session-id",
    "mcp-protocol-version",
    "last-event-id",
])

const AUTH_OPTIONS: readonly { value: McpAuthKind; label: string }[] = [
    { value: "none", label: "None" },
    { value: "oauth", label: "OAuth" },
    { value: "headers", label: "Headers" },
]

export type AddMcpServerInput = {
    name: string
    handle: string
    url: string
    auth_kind: McpAuthKind
    headers: readonly McpHeaderInput[]
    client_id?: string
    client_secret?: string
}

export type AddMcpServerDialogProps = {
    /** Servers without dynamic client registration need a client ID and secret for OAuth. */
    supportsDynamicRegistration?: boolean
    initialValues?: Partial<AddMcpServerInput>
    isSubmitting?: boolean
    onClose: () => void
    onSubmit: (input: AddMcpServerInput) => void
}

type HeaderRow = McpHeaderInput & { row_id: string }

type FormState = Required<Omit<AddMcpServerInput, "headers">> & { headers: HeaderRow[]; is_attempted: boolean }

type FormErrors = {
    handle?: string
    url?: string
    client_id?: string
    client_secret?: string
    headers: { name?: string; value?: string }[]
}

const headerRow = (header: McpHeaderInput = { name: "", value: "" }): HeaderRow => ({
    ...header,
    row_id: crypto.randomUUID(),
})

function handleError(handle: string) {
    if (handle === "denrei") return 'The handle "denrei" is reserved.'
    return handle && !HANDLE_PATTERN.test(handle)
        ? "Use 1 to 20 lowercase letters, digits or hyphens, starting with a letter."
        : undefined
}

function urlError(url: string) {
    if (!url) return undefined
    const protocol = URL.canParse(url) ? new URL(url).protocol : ""
    if (protocol === "https:") return undefined
    return protocol === "http:" ? "Use an https:// URL." : "Enter a valid https:// URL."
}

/** Format errors show at once; a missing field shows only after a submit attempt. */
function formErrors(form: FormState, needsClient: boolean): FormErrors {
    const required = (value: string, message: string) => (form.is_attempted && !value.trim() ? message : undefined)
    const headers = form.auth_kind === "headers" ? form.headers : []
    const names = headers.map((header) => header.name.trim().toLowerCase())
    return {
        handle: handleError(form.handle.trim()),
        url: urlError(form.url.trim()),
        client_id: needsClient ? required(form.client_id, "Enter a client ID.") : undefined,
        client_secret: needsClient ? required(form.client_secret, "Enter a client secret.") : undefined,
        headers: headers.map((header, index) => {
            const name = names[index] ?? ""
            return {
                name: RESERVED_HEADERS.has(name)
                    ? `The header "${header.name.trim()}" is reserved.`
                    : name && names.indexOf(name) < index
                      ? "Use each header name once."
                      : required(header.name, "Enter a header name."),
                value:
                    header.value.length > MAX_HEADER_VALUE_LENGTH
                        ? "Use 4,096 characters or fewer."
                        : required(header.value, "Enter a header value."),
            }
        }),
    }
}

const hasError = ({ headers, ...fields }: FormErrors) =>
    Object.values(fields).some(Boolean) || headers.some((header) => header.name || header.value)

export function AddMcpServerDialog({
    supportsDynamicRegistration = true,
    initialValues,
    isSubmitting = false,
    onClose,
    onSubmit,
}: AddMcpServerDialogProps) {
    const errorIdPrefix = useId()
    const [form, setForm] = useState<FormState>(() => ({
        name: "",
        handle: "",
        url: "",
        auth_kind: "none",
        client_id: "",
        client_secret: "",
        ...initialValues,
        headers: initialValues?.headers?.map(headerRow) ?? [headerRow()],
        is_attempted: false,
    }))

    const needsClient = form.auth_kind === "oauth" && !supportsDynamicRegistration
    const errors = formErrors(form, needsClient)
    const canSubmit = Boolean(form.name.trim() && form.handle.trim() && form.url.trim()) && !hasError(errors)

    const change = (patch: Partial<FormState>) => setForm((current) => ({ ...current, ...patch }))
    const changeHeaders = (update: (headers: HeaderRow[]) => HeaderRow[]) =>
        setForm((current) => ({ ...current, headers: update(current.headers) }))
    const updateHeader = (row_id: string, patch: Partial<McpHeaderInput>) =>
        changeHeaders((headers) => headers.map((row) => (row.row_id === row_id ? { ...row, ...patch } : row)))

    const submit = () => {
        const attempted = { ...form, is_attempted: true }
        setForm(attempted)
        if (isSubmitting || hasError(formErrors(attempted, needsClient))) return
        onSubmit({
            name: form.name.trim(),
            handle: form.handle.trim(),
            url: form.url.trim(),
            auth_kind: form.auth_kind,
            headers:
                form.auth_kind === "headers"
                    ? form.headers.map((header) => ({ name: header.name.trim(), value: header.value }))
                    : [],
            ...(needsClient && { client_id: form.client_id.trim(), client_secret: form.client_secret }),
        })
    }

    return (
        <DialogShell
            open
            onOpenChange={(next) => !next && onClose()}
            title="Add MCP server"
            width={DIALOG_WIDTH_PX}
            onSubmit={submit}
            footerStart={
                <p className="min-w-0 flex-1 text-fg-tertiary text-meta">
                    Runners in this workspace receive this server's credentials.
                </p>
            }
            primary={{ label: isSubmitting ? "Adding…" : "Add server", disabled: !canSubmit || isSubmitting }}
        >
            <TextField
                label="Name"
                value={form.name}
                onChange={(event) => change({ name: event.target.value })}
                placeholder="GitHub"
            />
            <TextField
                label="Handle"
                value={form.handle}
                onChange={(event) => change({ handle: event.target.value })}
                error={errors.handle}
                placeholder="github"
                className="font-mono"
            />
            <TextField
                label="URL"
                type="url"
                value={form.url}
                onChange={(event) => change({ url: event.target.value })}
                error={errors.url}
                placeholder="https://mcp.example.com"
            />
            <Field group label="Auth">
                <OptionSelect
                    label="Auth"
                    value={form.auth_kind}
                    options={AUTH_OPTIONS}
                    onChange={(auth_kind) => change({ auth_kind })}
                    className="w-full"
                />
            </Field>
            {needsClient && (
                <>
                    <TextField
                        label="Client ID"
                        value={form.client_id}
                        onChange={(event) => change({ client_id: event.target.value })}
                        error={errors.client_id}
                    />
                    <TextField
                        label="Client secret"
                        type="password"
                        autoComplete="new-password"
                        value={form.client_secret}
                        onChange={(event) => change({ client_secret: event.target.value })}
                        error={errors.client_secret}
                    />
                </>
            )}
            {form.auth_kind === "headers" && (
                <Field group label="Headers">
                    {form.headers.map((header, index) => {
                        const { name: nameError, value: valueError } = errors.headers[index] ?? {}
                        const nameErrorId = `${errorIdPrefix}-${header.row_id}-name`
                        const valueErrorId = `${errorIdPrefix}-${header.row_id}-value`
                        return (
                            <div key={header.row_id} className="flex flex-col gap-1">
                                <div className="flex items-center gap-1.5">
                                    <Input
                                        aria-label={`Header ${index + 1} name`}
                                        aria-invalid={nameError ? true : undefined}
                                        aria-describedby={nameError ? nameErrorId : undefined}
                                        value={header.name}
                                        onChange={(event) => updateHeader(header.row_id, { name: event.target.value })}
                                        placeholder="Authorization"
                                        className="font-mono"
                                    />
                                    <Input
                                        aria-label={`Header ${index + 1} value`}
                                        type="password"
                                        autoComplete="new-password"
                                        aria-invalid={valueError ? true : undefined}
                                        aria-describedby={valueError ? valueErrorId : undefined}
                                        value={header.value}
                                        onChange={(event) => updateHeader(header.row_id, { value: event.target.value })}
                                        placeholder="Secret value"
                                    />
                                    {form.headers.length > 1 && (
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon-sm"
                                            aria-label={`Remove header ${index + 1}`}
                                            onClick={() =>
                                                changeHeaders((headers) =>
                                                    headers.filter((row) => row.row_id !== header.row_id),
                                                )
                                            }
                                        >
                                            <Trash2 />
                                        </Button>
                                    )}
                                </div>
                                {nameError && <FieldError id={nameErrorId}>{nameError}</FieldError>}
                                {valueError && <FieldError id={valueErrorId}>{valueError}</FieldError>}
                            </div>
                        )
                    })}
                    {form.headers.length < MAX_HEADERS && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="self-start"
                            onClick={() => changeHeaders((headers) => [...headers, headerRow()])}
                        >
                            <Plus />
                            Add header
                        </Button>
                    )}
                </Field>
            )}
        </DialogShell>
    )
}
