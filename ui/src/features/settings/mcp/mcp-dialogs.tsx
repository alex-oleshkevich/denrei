import { TextField } from "@denrei/kit/components/app/auth-fields"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { apiFormErrors } from "@denrei/kit/components/app/form"
import { Field } from "@denrei/kit/components/app/settings/controls"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Button } from "@denrei/kit/components/ui/button"
import { FieldError } from "@denrei/kit/components/ui/field"
import { Input } from "@denrei/kit/components/ui/input"
import { Plus, Trash2 } from "lucide-react"
import { type RefObject, useRef, useState } from "react"
import type { CommandContext } from "@/commands"
import {
    type McpAuthKind,
    type McpClient,
    type McpHeader,
    type McpServer,
    type McpServers,
    type NewMcpServer,
    needsClient,
    showError,
} from "./mcp-servers-data"

const DIALOG_WIDTH_PX = 480
const MAX_HEADERS = 20
const ADD_FIELDS = ["name", "handle", "url", "headers"]

const AUTH_OPTIONS: readonly { value: McpAuthKind; label: string }[] = [
    { value: "none", label: "None" },
    { value: "oauth", label: "OAuth" },
    { value: "headers", label: "Headers" },
]

type HeaderRow = McpHeader & { row_id: string }

const headerRow = (): HeaderRow => ({ name: "", value: "", row_id: crypto.randomUUID() })

const headerInput = (rows: readonly HeaderRow[]): McpHeader[] =>
    rows.map(({ name, value }) => ({ name: name.trim(), value }))

const isFilled = (rows: readonly HeaderRow[]) => rows.every((row) => row.name.trim() && row.value)

type HeaderFieldsProps = {
    rows: readonly HeaderRow[]
    /** The server's message for the headers as a whole. */
    error?: string
    readOnly: boolean
    firstFieldRef?: RefObject<HTMLInputElement | null>
    onChange: (rows: HeaderRow[]) => void
}

function HeaderFields({ rows, error, readOnly, firstFieldRef, onChange }: HeaderFieldsProps) {
    const update = (row_id: string, patch: Partial<McpHeader>) =>
        onChange(rows.map((row) => (row.row_id === row_id ? { ...row, ...patch } : row)))

    return (
        <Field group label="Headers">
            {rows.map((row, index) => (
                <div key={row.row_id} className="flex flex-wrap items-center gap-controls-1.5">
                    <Input
                        ref={index === 0 ? firstFieldRef : undefined}
                        aria-label={`Header ${index + 1} name`}
                        value={row.name}
                        onChange={(event) => update(row.row_id, { name: event.target.value })}
                        readOnly={readOnly}
                        placeholder="Authorization"
                        className="flex-1 basis-40 font-mono"
                    />
                    <Input
                        aria-label={`Header ${index + 1} value`}
                        type="password"
                        autoComplete="new-password"
                        value={row.value}
                        onChange={(event) => update(row.row_id, { value: event.target.value })}
                        readOnly={readOnly}
                        placeholder="Secret value"
                        className="flex-1 basis-40"
                    />
                    {rows.length > 1 && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Remove header ${index + 1}`}
                            disabled={readOnly}
                            onClick={() => onChange(rows.filter((other) => other.row_id !== row.row_id))}
                        >
                            <Trash2 />
                        </Button>
                    )}
                </div>
            ))}
            {error && <FieldError>{error}</FieldError>}
            {rows.length < MAX_HEADERS && (
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="self-start"
                    disabled={readOnly}
                    onClick={() => onChange([...rows, headerRow()])}
                >
                    <Plus />
                    Add header
                </Button>
            )}
        </Field>
    )
}

export type AddMcpServerDialogProps = {
    defaultAuthKind?: McpAuthKind
    isSubmitting?: boolean
    /** The failed request, if any: its field messages show on their fields. */
    error?: unknown
    onClose: () => void
    onSubmit: (input: NewMcpServer) => void
}

export function AddMcpServerDialog({
    defaultAuthKind = "none",
    isSubmitting = false,
    error,
    onClose,
    onSubmit,
}: AddMcpServerDialogProps) {
    const nameRef = useRef<HTMLInputElement>(null)
    const [name, setName] = useState("")
    const [handle, setHandle] = useState("")
    const [url, setUrl] = useState("")
    const [authKind, setAuthKind] = useState(defaultAuthKind)
    const [headers, setHeaders] = useState(() => [headerRow()])
    const errors = apiFormErrors(error, ADD_FIELDS)
    const hasHeaders = authKind === "headers"
    const canSubmit =
        Boolean(name.trim() && handle.trim() && url.trim()) && (!hasHeaders || isFilled(headers)) && !isSubmitting

    const submit = () =>
        canSubmit &&
        onSubmit({
            name: name.trim(),
            handle: handle.trim(),
            url: url.trim(),
            auth_kind: authKind,
            ...(hasHeaders && { headers: headerInput(headers) }),
        })

    return (
        <DialogShell
            open
            onOpenChange={(next) => !next && !isSubmitting && onClose()}
            title="Add MCP server"
            width={DIALOG_WIDTH_PX}
            onSubmit={submit}
            initialFocus={nameRef}
            footerStart={
                <p className="min-w-0 flex-1 text-fg-tertiary text-meta">
                    Runners in this workspace receive this server's credentials.
                </p>
            }
            primary={{ label: isSubmitting ? "Adding…" : "Add server", disabled: !canSubmit }}
        >
            <TextField
                ref={nameRef}
                label="Name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                readOnly={isSubmitting}
                error={errors.fields.name}
                placeholder="GitHub"
            />
            <TextField
                label="Handle"
                value={handle}
                onChange={(event) => setHandle(event.target.value)}
                readOnly={isSubmitting}
                error={errors.fields.handle}
                placeholder="github"
                className="font-mono"
            />
            <TextField
                label="URL"
                type="url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                readOnly={isSubmitting}
                error={errors.fields.url}
                placeholder="https://mcp.example.com"
            />
            <Field group label="Auth">
                <OptionSelect
                    label="Auth"
                    value={authKind}
                    options={AUTH_OPTIONS}
                    onChange={setAuthKind}
                    disabled={isSubmitting}
                    className="w-full"
                />
            </Field>
            {hasHeaders && (
                <HeaderFields
                    rows={headers}
                    error={errors.fields.headers}
                    readOnly={isSubmitting}
                    onChange={setHeaders}
                />
            )}
            {errors.form && <FieldError>{errors.form}</FieldError>}
        </DialogShell>
    )
}

export type McpClientDialogProps = {
    name: string
    isSubmitting?: boolean
    /** The failed request, if any. */
    error?: unknown
    onClose: () => void
    onSubmit: (client: McpClient) => void
}

export function McpClientDialog({ name, isSubmitting = false, error, onClose, onSubmit }: McpClientDialogProps) {
    const clientIdRef = useRef<HTMLInputElement>(null)
    const [clientId, setClientId] = useState("")
    const [clientSecret, setClientSecret] = useState("")
    const errors = apiFormErrors(error, ["client_id", "client_secret"])
    const canSubmit = Boolean(clientId.trim()) && !isSubmitting

    return (
        <DialogShell
            open
            onOpenChange={(next) => !next && !isSubmitting && onClose()}
            title={`Reconnect ${name}`}
            description="This server needs a client from its OAuth app."
            width={DIALOG_WIDTH_PX}
            // A public client has no secret, so an empty one is left out.
            onSubmit={() =>
                canSubmit &&
                onSubmit({ client_id: clientId.trim(), ...(clientSecret && { client_secret: clientSecret }) })
            }
            initialFocus={clientIdRef}
            primary={{ label: isSubmitting ? "Connecting…" : "Reconnect", disabled: !canSubmit }}
        >
            <TextField
                ref={clientIdRef}
                label="Client ID"
                value={clientId}
                onChange={(event) => setClientId(event.target.value)}
                error={errors.fields.client_id}
                readOnly={isSubmitting}
            />
            <TextField
                label="Client secret"
                hint="Leave it empty for a public client."
                type="password"
                autoComplete="new-password"
                value={clientSecret}
                onChange={(event) => setClientSecret(event.target.value)}
                error={errors.fields.client_secret}
                readOnly={isSubmitting}
            />
            {errors.form && <FieldError>{errors.form}</FieldError>}
        </DialogShell>
    )
}

export type McpHeadersDialogProps = {
    name: string
    isSubmitting?: boolean
    /** The failed request, if any. */
    error?: unknown
    onClose: () => void
    onSubmit: (headers: McpHeader[]) => void
}

export function McpHeadersDialog({ name, isSubmitting = false, error, onClose, onSubmit }: McpHeadersDialogProps) {
    const firstFieldRef = useRef<HTMLInputElement>(null)
    const [rows, setRows] = useState(() => [headerRow()])
    const errors = apiFormErrors(error, ["headers"])
    const canSubmit = isFilled(rows) && !isSubmitting

    return (
        <DialogShell
            open
            onOpenChange={(next) => !next && !isSubmitting && onClose()}
            title={`Reconnect ${name}`}
            description="Enter this server's headers again. They replace the saved ones."
            width={DIALOG_WIDTH_PX}
            onSubmit={() => canSubmit && onSubmit(headerInput(rows))}
            initialFocus={firstFieldRef}
            primary={{ label: isSubmitting ? "Reconnecting…" : "Reconnect", disabled: !canSubmit }}
        >
            <HeaderFields
                rows={rows}
                error={errors.fields.headers}
                readOnly={isSubmitting}
                firstFieldRef={firstFieldRef}
                onChange={setRows}
            />
            {errors.form && <FieldError>{errors.form}</FieldError>}
        </DialogShell>
    )
}

type McpDialog = {
    kind: "client" | "headers" | "remove"
    server: McpServer
    isSubmitting?: boolean
    error?: unknown
}

/** A server's reconnect and remove dialogs, and the commands that open them. */
export function useMcpServerDialogs(mcp: McpServers, onRemove?: () => void) {
    const [dialog, setDialog] = useState<McpDialog>()
    const open = (kind: McpDialog["kind"], server: McpServer) => setDialog({ kind, server })
    const close = () => setDialog(undefined)
    // A finished sign-in start leaves the page, so only a failure ends the submit.
    const submit = (request: Promise<unknown>, onDone?: () => void) => {
        setDialog((current) => current && { ...current, isSubmitting: true, error: undefined })
        request.then(onDone, (error) => setDialog((current) => current && { ...current, isSubmitting: false, error }))
    }

    const commandsFor = (server: McpServer): NonNullable<CommandContext["mcpServer"]> => ({
        allTools: server.all_tools,
        canReconnect: server.auth_kind !== "none",
        canChangeClient: server.auth_kind === "oauth",
        refresh: () => mcp.refresh(server),
        reconnect: () =>
            server.auth_kind === "headers"
                ? open("headers", server)
                : void mcp
                      .connect(server)
                      .catch((error) => (needsClient(error) ? open("client", server) : showError(error))),
        changeClient: () => open("client", server),
        setAllTools: (all_tools) => mcp.setAllTools(server, all_tools),
        remove: () => open("remove", server),
    })

    const shared = { isSubmitting: dialog?.isSubmitting, error: dialog?.error, onClose: close }
    const dialogs = dialog && (
        <>
            {dialog.kind === "client" && (
                <McpClientDialog
                    {...shared}
                    name={dialog.server.name}
                    onSubmit={(client) => submit(mcp.connect(dialog.server, client))}
                />
            )}
            {dialog.kind === "headers" && (
                <McpHeadersDialog
                    {...shared}
                    name={dialog.server.name}
                    onSubmit={(headers) => submit(mcp.reconnectHeaders(dialog.server, headers), close)}
                />
            )}
            <ConfirmDialog
                open={dialog.kind === "remove"}
                onOpenChange={(next) => !next && close()}
                title={`Remove ${dialog.server.name}?`}
                description="Agents lose its tools at once, also in running sessions."
                confirmLabel="Remove"
                onConfirm={() => {
                    onRemove?.()
                    mcp.remove(dialog.server)
                }}
            />
        </>
    )

    return { commandsFor, openClient: (server: McpServer) => open("client", server), dialogs }
}
