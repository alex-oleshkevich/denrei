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
    auth: McpAuthKind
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

type HeaderRow = McpHeaderInput & { row_id: number }

let nextHeaderRowId = 0
const newHeaderRow = (header?: McpHeaderInput): HeaderRow => ({
    row_id: nextHeaderRowId++,
    name: "",
    value: "",
    ...header,
})

const handleError = (handle: string) => {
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

const headerNameError = (name: string) =>
    RESERVED_HEADERS.has(name.trim().toLowerCase()) ? `The header "${name.trim()}" is reserved.` : undefined

export function AddMcpServerDialog({
    supportsDynamicRegistration = true,
    initialValues,
    isSubmitting = false,
    onClose,
    onSubmit,
}: AddMcpServerDialogProps) {
    const errorIdPrefix = useId()
    const [name, setName] = useState(initialValues?.name ?? "")
    const [handle, setHandle] = useState(initialValues?.handle ?? "")
    const [url, setUrl] = useState(initialValues?.url ?? "")
    const [auth, setAuth] = useState<McpAuthKind>(initialValues?.auth ?? "none")
    const [headers, setHeaders] = useState(() => initialValues?.headers?.map(newHeaderRow) ?? [newHeaderRow()])
    const [clientId, setClientId] = useState(initialValues?.client_id ?? "")
    const [clientSecret, setClientSecret] = useState(initialValues?.client_secret ?? "")
    const [isAttempted, setIsAttempted] = useState(false)

    const needsClient = auth === "oauth" && !supportsDynamicRegistration
    const handleProblem = handleError(handle.trim())
    const urlProblem = urlError(url.trim())
    const shownHeaders = auth === "headers" ? headers : []
    const headerProblems = shownHeaders.map((header) => headerNameError(header.name))
    const hasMissingField =
        (needsClient && (!clientId.trim() || !clientSecret)) ||
        shownHeaders.some((header) => Boolean(header.name.trim()) !== Boolean(header.value))
    const canSubmit = Boolean(
        name.trim() && handle.trim() && url.trim() && !handleProblem && !urlProblem && !headerProblems.some(Boolean),
    )

    const submit = () => {
        setIsAttempted(true)
        if (!canSubmit || hasMissingField || isSubmitting) return
        onSubmit({
            name: name.trim(),
            handle: handle.trim(),
            url: url.trim(),
            auth,
            headers: shownHeaders
                .filter((header) => header.name.trim())
                .map((header) => ({ name: header.name.trim(), value: header.value })),
            ...(needsClient && { client_id: clientId.trim(), client_secret: clientSecret }),
        })
    }

    const updateHeader = (row_id: number, patch: Partial<McpHeaderInput>) =>
        setHeaders((current) => current.map((row) => (row.row_id === row_id ? { ...row, ...patch } : row)))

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
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="GitHub"
            />
            <TextField
                label="Handle"
                value={handle}
                onChange={(event) => setHandle(event.target.value)}
                error={handleProblem}
                placeholder="github"
                className="font-mono"
            />
            <TextField
                label="URL"
                type="url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                error={urlProblem}
                placeholder="https://mcp.example.com"
            />
            <Field group label="Auth">
                <OptionSelect label="Auth" value={auth} options={AUTH_OPTIONS} onChange={setAuth} className="w-full" />
            </Field>
            {needsClient && (
                <>
                    <TextField
                        label="Client ID"
                        value={clientId}
                        onChange={(event) => setClientId(event.target.value)}
                        error={isAttempted && !clientId.trim() ? "Enter a client ID." : undefined}
                    />
                    <TextField
                        label="Client secret"
                        type="password"
                        autoComplete="new-password"
                        value={clientSecret}
                        onChange={(event) => setClientSecret(event.target.value)}
                        error={isAttempted && !clientSecret ? "Enter a client secret." : undefined}
                    />
                </>
            )}
            {auth === "headers" && (
                <Field group label="Headers">
                    {headers.map((header, index) => {
                        const nameError =
                            headerProblems[index] ??
                            (isAttempted && !header.name.trim() && header.value ? "Enter a header name." : undefined)
                        const valueError =
                            isAttempted && header.name.trim() && !header.value ? "Enter a header value." : undefined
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
                                    {headers.length > 1 && (
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon-sm"
                                            aria-label={`Remove header ${index + 1}`}
                                            onClick={() =>
                                                setHeaders((current) =>
                                                    current.filter((row) => row.row_id !== header.row_id),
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
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="self-start"
                        onClick={() => setHeaders((current) => [...current, newHeaderRow()])}
                    >
                        <Plus />
                        Add header
                    </Button>
                </Field>
            )}
        </DialogShell>
    )
}
