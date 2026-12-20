import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { Field, inputClass } from "@denrei/kit/components/app/settings/controls"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Button } from "@denrei/kit/components/ui/button"
import { FieldError } from "@denrei/kit/components/ui/field"
import { Info, Plus, Trash2 } from "lucide-react"
import { useState } from "react"
import type { McpAuthKind, McpHeaderInput } from "./mcp-data"

const DIALOG_WIDTH_PX = 480
const HANDLE_MAX_LENGTH = 20
const HANDLE_PATTERN = /^[a-z][a-z0-9-]{0,19}$/
const RESERVED_HANDLES = new Set(["denrei"])
const RESERVED_HEADERS = new Set([
    "host",
    "content-length",
    "transfer-encoding",
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "upgrade",
    "cookie",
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
    auth: McpAuthKind
    headers: readonly McpHeaderInput[]
    client_id?: string
    client_secret?: string
}

export type AddMcpServerDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    supportsDynamicRegistration?: boolean
    initialValues?: Partial<AddMcpServerInput>
    onSubmit: (input: AddMcpServerInput) => void
}

function handleError(handle: string): string | undefined {
    if (!handle) return undefined
    if (!HANDLE_PATTERN.test(handle)) return "Use 1 to 20 lowercase letters, digits or hyphens, starting with a letter."
    if (RESERVED_HANDLES.has(handle)) return 'The handle "denrei" is reserved.'
    return undefined
}

function urlError(value: string): string | undefined {
    if (!value) return undefined
    try {
        const parsed = new URL(value)
        if (parsed.protocol === "http:") return "Use an https:// URL."
        if (parsed.protocol !== "https:") return "Enter a valid https:// URL."
    } catch {
        return "Enter a valid https:// URL."
    }
    return undefined
}

function headerNameError(name: string): string | undefined {
    const normalized = name.trim().toLowerCase()
    if (!normalized) return undefined
    if (RESERVED_HEADERS.has(normalized)) return `The header "${name.trim()}" is reserved.`
    return undefined
}

export function AddMcpServerDialog({
    open,
    onOpenChange,
    supportsDynamicRegistration = true,
    initialValues,
    onSubmit,
}: AddMcpServerDialogProps) {
    if (!open) return null
    return (
        <AddMcpServerForm
            supportsDynamicRegistration={supportsDynamicRegistration}
            initialValues={initialValues}
            onClose={() => onOpenChange(false)}
            onSubmit={onSubmit}
        />
    )
}

type AddMcpServerFormProps = {
    supportsDynamicRegistration: boolean
    initialValues?: Partial<AddMcpServerInput>
    onClose: () => void
    onSubmit: (input: AddMcpServerInput) => void
}

function AddMcpServerForm({ supportsDynamicRegistration, initialValues, onClose, onSubmit }: AddMcpServerFormProps) {
    const [name, setName] = useState(initialValues?.name ?? "")
    const [handle, setHandle] = useState(initialValues?.handle ?? "")
    const [url, setUrl] = useState(initialValues?.url ?? "")
    const [auth, setAuth] = useState<McpAuthKind>(initialValues?.auth ?? "none")
    const [headers, setHeaders] = useState<readonly McpHeaderInput[]>(
        initialValues?.headers?.length ? initialValues.headers : [{ name: "", value: "" }],
    )
    const [clientId, setClientId] = useState(initialValues?.client_id ?? "")
    const [clientSecret, setClientSecret] = useState(initialValues?.client_secret ?? "")

    const badHandle = handleError(handle.trim())
    const badUrl = urlError(url.trim())
    const headerErrors = auth === "headers" ? headers.map((header) => headerNameError(header.name)) : []
    const hasHeaderError = headerErrors.some(Boolean)
    const canSubmit = Boolean(name.trim() && handle.trim() && url.trim() && !badHandle && !badUrl && !hasHeaderError)

    const submit = () => {
        if (!canSubmit) return
        onSubmit({
            name: name.trim(),
            handle: handle.trim(),
            url: url.trim(),
            auth,
            headers: auth === "headers" ? headers.filter((header) => header.name.trim()) : [],
            ...(auth === "oauth" && !supportsDynamicRegistration
                ? { client_id: clientId.trim(), client_secret: clientSecret }
                : {}),
        })
    }

    const updateHeader = (index: number, patch: Partial<McpHeaderInput>) =>
        setHeaders((current) => current.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)))

    return (
        <DialogShell
            open
            onOpenChange={(next) => !next && onClose()}
            title="Add MCP server"
            width={DIALOG_WIDTH_PX}
            onSubmit={submit}
            primary={{ label: "Add server", disabled: !canSubmit }}
        >
            <p className="flex items-start gap-2 rounded-md border border-line-primary bg-band px-3 py-2 text-fg-secondary text-meta">
                <Info aria-hidden className="mt-0.5 size-3.5 shrink-0 text-fg-tertiary" />
                <span>Runners in this workspace receive this server's credentials.</span>
            </p>
            <Field label="Name">
                <input
                    aria-label="Name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="GitHub"
                    className={inputClass}
                />
            </Field>
            <Field label="Handle" hint={badHandle ? <FieldError>{badHandle}</FieldError> : undefined}>
                <input
                    aria-label="Handle"
                    aria-invalid={badHandle ? true : undefined}
                    value={handle}
                    maxLength={HANDLE_MAX_LENGTH}
                    onChange={(event) => setHandle(event.target.value)}
                    placeholder="github"
                    className={`${inputClass} font-mono`}
                />
            </Field>
            <Field label="URL" hint={badUrl ? <FieldError>{badUrl}</FieldError> : undefined}>
                <input
                    aria-label="URL"
                    aria-invalid={badUrl ? true : undefined}
                    type="url"
                    value={url}
                    onChange={(event) => setUrl(event.target.value)}
                    placeholder="https://mcp.example.com"
                    className={inputClass}
                />
            </Field>
            <Field group label="Auth">
                <OptionSelect label="Auth" value={auth} options={AUTH_OPTIONS} onChange={setAuth} className="w-full" />
            </Field>
            {auth === "oauth" && !supportsDynamicRegistration && (
                <>
                    <Field label="Client ID">
                        <input
                            aria-label="Client ID"
                            value={clientId}
                            onChange={(event) => setClientId(event.target.value)}
                            className={inputClass}
                        />
                    </Field>
                    <Field label="Client secret">
                        <input
                            aria-label="Client secret"
                            type="password"
                            autoComplete="new-password"
                            value={clientSecret}
                            onChange={(event) => setClientSecret(event.target.value)}
                            className={inputClass}
                        />
                    </Field>
                </>
            )}
            {auth === "headers" && (
                <Field group label="Headers">
                    {headers.map((header, index) => {
                        const error = headerErrors[index]
                        const key = `header-${index}`
                        return (
                            <div key={key} className="flex flex-col gap-1">
                                <div className="flex items-center gap-1.5">
                                    <input
                                        aria-label={`Header ${index + 1} name`}
                                        aria-invalid={error ? true : undefined}
                                        value={header.name}
                                        onChange={(event) => updateHeader(index, { name: event.target.value })}
                                        placeholder="Authorization"
                                        className={`${inputClass} font-mono`}
                                    />
                                    <input
                                        aria-label={`Header ${index + 1} value`}
                                        type="password"
                                        autoComplete="new-password"
                                        value={header.value}
                                        onChange={(event) => updateHeader(index, { value: event.target.value })}
                                        placeholder="Secret value"
                                        className={inputClass}
                                    />
                                    {headers.length > 1 && (
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon-sm"
                                            aria-label={`Remove header ${index + 1}`}
                                            onClick={() =>
                                                setHeaders((current) =>
                                                    current.filter((_, rowIndex) => rowIndex !== index),
                                                )
                                            }
                                        >
                                            <Trash2 />
                                        </Button>
                                    )}
                                </div>
                                {error && <FieldError>{error}</FieldError>}
                            </div>
                        )
                    })}
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="self-start"
                        onClick={() => setHeaders((current) => [...current, { name: "", value: "" }])}
                    >
                        <Plus />
                        Add header
                    </Button>
                </Field>
            )}
        </DialogShell>
    )
}
