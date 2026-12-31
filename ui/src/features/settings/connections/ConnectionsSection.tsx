import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { CopyButton } from "@denrei/kit/components/app/copy-button"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Field, inputClass } from "@denrei/kit/components/app/settings/controls"
import { SettingsBox, SettingsRow, SettingsToolbar } from "@denrei/kit/components/app/settings/layout"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { toast } from "@denrei/kit/components/ui/toast"
import { KeyRound, Plug, Plus } from "lucide-react"
import { useState } from "react"
import { type ProjectAccess, ProjectAccessField, type ProjectData } from "@/features/projects"
import { apiErrorMessage } from "@/lib/api"
import { EditProjectsDialog } from "./EditProjectsDialog"

const DAY_MS = 24 * 60 * 60 * 1000
const NAME_MAX_LENGTH = 100
const DEFAULT_EXPIRY_DAYS = "90"
const SKELETON_ROW_IDS = ["first", "second"]
const SCOPE_OPTIONS: { value: NewKeyInput["scope"]; label: string }[] = [
    { value: "read", label: "Read" },
    { value: "write", label: "Read and write" },
]
const EXPIRY_OPTIONS = [
    { value: "30", label: "30 days" },
    { value: "90", label: "90 days" },
    { value: "365", label: "1 year" },
    { value: "", label: "No expiration" },
]

export type ConnectionData = {
    connection_id: string
    name: string | null
    client_name: string | null
    agent_name?: string | null
    scope: "read" | "write"
    project_ids: string[] | null
    expires_at: string | null
    created_at: string
}

export type NewKeyInput = {
    name: string
    scope: "read" | "write"
    project_ids: ProjectAccess
    expires_in_days?: number
}

export type NewKeyDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    projects: readonly ProjectData[]
    onCreate: (input: NewKeyInput) => Promise<string>
}

function expiryText(expires_at: string | null) {
    if (!expires_at) return "Never expires"
    const days = Math.ceil((Date.parse(expires_at) - Date.now()) / DAY_MS)
    if (days <= 0) return "Expired"
    return `Expires in ${days} ${days === 1 ? "day" : "days"}`
}

function projectsText(project_ids: string[] | null, projects: readonly ProjectData[]) {
    if (project_ids === null) return "All projects"
    const names = projects.filter((project) => project_ids.includes(project.project_id)).map((project) => project.name)
    return names.length > 0 ? names.join(", ") : "No projects"
}

type TokenDialogProps = {
    token: string
    onClose: () => void
}

function TokenDialog({ token, onClose }: TokenDialogProps) {
    return (
        <DialogShell
            open
            onOpenChange={(next) => !next && onClose()}
            title="Copy your new key"
            width={480}
            secondary={false}
            primary={{ label: "Done", onClick: onClose }}
        >
            <p className="text-fg-secondary text-ui">It can't be shown again. Store it in a secret manager.</p>
            <div className="flex items-center gap-1.5">
                <input
                    readOnly
                    aria-label="API key"
                    value={token}
                    className={`${inputClass} font-mono max-md:hidden`}
                />
                <code className="min-w-0 flex-1 break-all font-mono text-fg-primary md:hidden">{token}</code>
                <CopyButton text={token} what="key" />
            </div>
        </DialogShell>
    )
}

export function NewKeyDialog({ open, onOpenChange, projects, onCreate }: NewKeyDialogProps) {
    return open ? <NewKeyForm projects={projects} onClose={() => onOpenChange(false)} onCreate={onCreate} /> : null
}

type NewKeyFormProps = {
    projects: readonly ProjectData[]
    onClose: () => void
    onCreate: NewKeyDialogProps["onCreate"]
}

function NewKeyForm({ projects, onClose, onCreate }: NewKeyFormProps) {
    const [name, setName] = useState("")
    const [scope, setScope] = useState<NewKeyInput["scope"]>("read")
    const [projectAccess, setProjectAccess] = useState<ProjectAccess>(null)
    const [expiry, setExpiry] = useState(DEFAULT_EXPIRY_DAYS)
    const [token, setToken] = useState<string>()
    const [error, setError] = useState<string>()
    const [saving, setSaving] = useState(false)

    const create = async () => {
        setSaving(true)
        setError(undefined)
        try {
            setToken(
                await onCreate({
                    name: name.trim(),
                    scope,
                    project_ids: projectAccess,
                    expires_in_days: expiry ? Number(expiry) : undefined,
                }),
            )
        } catch (failure) {
            setError(apiErrorMessage(failure, "name"))
            setSaving(false)
        }
    }

    if (token) return <TokenDialog token={token} onClose={onClose} />

    return (
        <DialogShell
            open
            onOpenChange={(next) => !next && onClose()}
            title="New API key"
            width={480}
            onSubmit={create}
            primary={{
                label: saving ? "Creating…" : "Create key",
                disabled: !name.trim() || saving || projectAccess?.length === 0,
            }}
        >
            <Field label="Name" hint={error && <span className="text-error">{error}</span>}>
                <input
                    aria-label="Key name"
                    aria-invalid={error ? true : undefined}
                    value={name}
                    maxLength={NAME_MAX_LENGTH}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Laptop CLI"
                    className={inputClass}
                />
            </Field>
            <Field group label="Access" hint="Read can view. Read and write can also create and change.">
                <OptionSelect
                    label="Access"
                    value={scope}
                    options={SCOPE_OPTIONS}
                    onChange={setScope}
                    className="w-full"
                />
            </Field>
            <Field
                group
                label="Projects"
                hint="A key limited to projects cannot see other projects or workspace-wide data."
            >
                <ProjectAccessField projects={projects} value={projectAccess} onChange={setProjectAccess} />
            </Field>
            <Field group label="Expiration">
                <OptionSelect
                    label="Expiration"
                    value={expiry}
                    options={EXPIRY_OPTIONS}
                    onChange={setExpiry}
                    className="w-full"
                />
            </Field>
        </DialogShell>
    )
}

export type ConnectionsSectionProps = {
    connections: readonly ConnectionData[]
    isLoading?: boolean
    error?: string
    projects: readonly ProjectData[]
    onCreate: (input: NewKeyInput) => Promise<string>
    onEditProjects: (connection_id: string, project_ids: ProjectAccess) => Promise<void>
    onRotate: (connection_id: string) => Promise<string>
    onRevoke: (connection_id: string) => void
}

export function ConnectionsSection({
    connections,
    isLoading = false,
    error,
    projects,
    onCreate,
    onEditProjects,
    onRotate,
    onRevoke,
}: ConnectionsSectionProps) {
    const [createOpen, setCreateOpen] = useState(false)
    const [editing, setEditing] = useState<ConnectionData>()
    const [revoking, setRevoking] = useState<ConnectionData>()
    const [rotatedToken, setRotatedToken] = useState<string>()
    const [rotating, setRotating] = useState(false)
    const shown = connections

    // One at a time: a second answer would replace the first key in the dialog, and it cannot be shown again.
    const rotate = (connection_id: string) => {
        setRotating(true)
        onRotate(connection_id)
            .then(setRotatedToken, (failure) => toast.add({ title: apiErrorMessage(failure), type: "error" }))
            .finally(() => setRotating(false))
    }

    return (
        <div className="@container/panel flex flex-col gap-4">
            <SettingsToolbar
                className="mb-0 max-md:mb-0"
                actions={
                    <Button onClick={() => setCreateOpen(true)}>
                        <Plus />
                        New API key
                    </Button>
                }
            />
            {error && (
                <p role="alert" className="py-10 text-center text-error text-ui">
                    {error}
                </p>
            )}
            {isLoading && (
                <SettingsBox>
                    {SKELETON_ROW_IDS.map((row_id) => (
                        <div key={row_id} className="flex min-h-14 items-center gap-3 p-4">
                            <Skeleton className="size-4 rounded-md" />
                            <Skeleton className="h-4 w-40" />
                        </div>
                    ))}
                </SettingsBox>
            )}
            {!isLoading && !error && shown.length === 0 && (
                <EmptyState
                    icon={<KeyRound />}
                    title="No API keys yet"
                    description="Create the first API key to connect an app."
                    action={
                        <Button onClick={() => setCreateOpen(true)}>
                            <Plus /> New API key
                        </Button>
                    }
                />
            )}
            {shown.length > 0 && (
                <SettingsBox>
                    {shown.map((connection) => {
                        const name = connection.client_name ?? connection.name ?? "Connected app"
                        const scope = connection.scope === "write" ? "Read and write" : "Read"
                        const projectNames = projectsText(connection.project_ids, projects)
                        const expiry = expiryText(connection.expires_at)

                        return (
                            <SettingsRow
                                key={connection.connection_id}
                                icon={connection.client_name ? <Plug /> : <KeyRound />}
                                title={<span className="block truncate">{name}</span>}
                                description={
                                    connection.agent_name ? (
                                        `Acts as ${connection.agent_name}`
                                    ) : (
                                        <span className="flex flex-wrap gap-x-1">
                                            <span className="shrink-0">{scope} ·</span>
                                            <span className="flex max-w-full gap-x-1">
                                                <span
                                                    title={projectNames}
                                                    className="truncate max-md:whitespace-normal"
                                                >
                                                    {projectNames}
                                                </span>
                                                ·
                                            </span>
                                            <span className="shrink-0">{expiry}</span>
                                        </span>
                                    )
                                }
                                menu={
                                    <RowMenu
                                        label={`Actions for ${connection.agent_name ? `${name} (${connection.agent_name})` : name}`}
                                        getActions={() => [
                                            ...(connection.agent_name
                                                ? []
                                                : [
                                                      {
                                                          id: "edit-projects",
                                                          label: "Edit projects",
                                                          onSelect: () => setEditing(connection),
                                                      },
                                                  ]),
                                            ...(connection.client_name || connection.agent_name || expiry === "Expired"
                                                ? []
                                                : [
                                                      {
                                                          id: "rotate",
                                                          label: "Rotate",
                                                          disabled: rotating,
                                                          onSelect: () => rotate(connection.connection_id),
                                                      },
                                                  ]),
                                            {
                                                id: "revoke",
                                                label: "Revoke",
                                                destructive: true,
                                                onSelect: () => setRevoking(connection),
                                            },
                                        ]}
                                    />
                                }
                            />
                        )
                    })}
                </SettingsBox>
            )}
            <NewKeyDialog open={createOpen} onOpenChange={setCreateOpen} projects={projects} onCreate={onCreate} />
            {rotatedToken && <TokenDialog token={rotatedToken} onClose={() => setRotatedToken(undefined)} />}
            <EditProjectsDialog
                connection={editing}
                projects={projects}
                onClose={() => setEditing(undefined)}
                onSave={onEditProjects}
            />
            <ConfirmDialog
                open={Boolean(revoking)}
                onOpenChange={(next) => !next && setRevoking(undefined)}
                title={`Revoke ${revoking?.client_name ?? revoking?.name ?? "this connection"}?`}
                description="Anything using it stops working at once. This can't be undone."
                confirmLabel="Revoke"
                onConfirm={() => revoking && onRevoke(revoking.connection_id)}
            />
        </div>
    )
}
