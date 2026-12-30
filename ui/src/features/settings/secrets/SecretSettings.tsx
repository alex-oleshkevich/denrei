import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { SettingsBox, SettingsGroup, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { StatusLabel } from "@denrei/kit/components/app/status-label"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { CheckCircle2, CircleX, KeyRound, Plus, Vault } from "lucide-react"
import { type ReactElement, type ReactNode, useState } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { CommandButton, commandActions, usePageCommandContext } from "@/commands"
import { useProjectEnvironments } from "@/features/environments/environments-data"
import { api, apiErrorMessage } from "@/lib/api"
import { ago } from "@/lib/dates"
import { useLiveFetch } from "@/lib/live"
import { workspaceAgents } from "../agents/agents-data"
import { useWorkspaceMembers } from "../members/members-data"
import { SettingsLinkRow, type SettingsLinkRowProps } from "../SettingsLinkRow"
import { type Provider, ProviderDialog, type Secret, SecretDialog, type SecretOptions } from "./secret-dialogs"

const ACTIONS = ["secret-edit", "secret-check", "secret-remove"]
const basePath = (workspace: string) => `/api/workspaces/${encodeURIComponent(workspace)}`

const RESULT = {
    allowed: { icon: CheckCircle2, label: "Allowed", iconClassName: "text-hue-green-solid" },
    failed: { icon: CircleX, label: "Failed", iconClassName: "text-error" },
}

function secretTitle(secret: Secret, environments: SecretOptions["environments"]) {
    if (secret.scope === "project") return secret.name
    const scope =
        secret.scope === "previews"
            ? "All previews"
            : (secret.pattern ??
              environments.find((env) => env.environment_id === secret.environment_id)?.name ??
              secret.environment_id)
    return `${scope}/${secret.name}`
}

type Access = {
    id: string
    agent_id: string
    session_id: string
    secret_id: string | null
    operation: string
    result: keyof typeof RESULT
    created_at: string
}

type SecretPageProps = {
    workspace: string
    adding?: boolean
    addLink: ReactElement
    onClose: () => void
}

function useProviders(workspace: string) {
    const { getToken } = useAuthAdapter()
    const path = `${basePath(workspace)}/secret-providers`
    const query = useLiveFetch(workspace, "secret_providers", "", () =>
        api<{ providers: Provider[] }>("GET", path, undefined, getToken),
    )
    return { path, query }
}

export function SecretProviders({ workspace, ...props }: SecretPageProps) {
    const { path, query } = useProviders(workspace)
    return (
        <BlockState
            loadingLabel="Loading secret providers"
            isLoading={query.isLoading}
            error={query.error ? apiErrorMessage(query.error) : undefined}
            errorTitle="Could not load secret providers"
            onRetry={() => void query.refetch()}
        >
            {query.data && (
                <EntryList
                    {...props}
                    path={path}
                    entries={query.data.providers}
                    noun="provider"
                    icon={<Vault />}
                    emptyDescription="Connect an external store to use references in project secrets."
                    describe={(provider) => ({
                        title: provider.name,
                        description: provider.url ?? "Service account",
                        status: provider.kind === "vault" ? "Vault" : "1Password",
                    })}
                    renderDialog={({ entry, ...dialog }) => <ProviderDialog provider={entry} {...dialog} />}
                />
            )}
        </BlockState>
    )
}

type ProjectSecretsProps = SecretPageProps & { project_id: string }

export function ProjectSecrets({ workspace, project_id, ...props }: ProjectSecretsProps) {
    const { getToken } = useAuthAdapter()
    const project = `${basePath(workspace)}/projects/${project_id}`
    const path = `${project}/secrets`
    const { query: providers } = useProviders(workspace)
    const members = useWorkspaceMembers(workspace)
    const environments = useProjectEnvironments(workspace, project_id)
    const secrets = useLiveFetch(workspace, ["project_secrets", "environments"], project_id, () =>
        api<{ secrets: Secret[] }>("GET", path, undefined, getToken),
    )
    const access = useLiveFetch(workspace, "secret_access", project_id, () =>
        api<{ access: Access[] }>("GET", `${project}/secret-access`, undefined, getToken),
    )
    usePageCommandContext({ secretAccess: { refresh: () => void access.refetch() } })

    const error = secrets.error || members.error || providers.error || environments.error
    const entries = secrets.data?.secrets ?? []
    const options: SecretOptions = {
        providers: providers.data?.providers ?? [],
        agents: workspaceAgents(members.members),
        environments: environments.data ?? [],
    }
    const secretNames = new Map(entries.map((entry) => [entry.id, secretTitle(entry, options.environments)]))
    const memberNames = new Map(members.members.map((member) => [member.user_id, member.name]))

    return (
        <BlockState
            loadingLabel="Loading secrets"
            isLoading={members.isLoading || providers.isLoading || environments.isLoading || secrets.isLoading}
            error={error ? apiErrorMessage(error) : undefined}
            errorTitle="Could not load secrets"
            onRetry={() => {
                if (members.error) location.reload()
                else {
                    void secrets.refetch()
                    void providers.refetch()
                    void environments.refetch()
                }
            }}
        >
            <EntryList
                {...props}
                path={path}
                entries={entries}
                noun="secret"
                icon={<KeyRound />}
                emptyDescription="Add a credential and choose which agents can use it."
                describe={(secret) => ({
                    title: secretTitle(secret, options.environments),
                    description: [
                        secret.provider_id
                            ? options.providers.find((provider) => provider.id === secret.provider_id)?.name
                            : "Built-in",
                        secret.description,
                    ]
                        .filter(Boolean)
                        .join(" · "),
                    status: secret.mode === "proxy" ? "Proxy" : "Direct",
                })}
                renderDialog={({ entry, ...dialog }) => <SecretDialog options={options} secret={entry} {...dialog} />}
            />
            <SettingsGroup
                title="Recent access"
                actions={
                    <CommandButton commandId="secret-access-refresh" variant="ghost">
                        Refresh
                    </CommandButton>
                }
            >
                <SettingsBox>
                    <BlockState
                        loadingLabel="Loading access log"
                        isLoading={access.isLoading}
                        error={access.error ? apiErrorMessage(access.error) : undefined}
                        errorTitle="Could not load access log"
                        onRetry={() => void access.refetch()}
                        empty={!access.data?.access.length && <SettingsRow title="No activity yet" />}
                    >
                        {access.data?.access.map((row) => (
                            <SettingsRow
                                key={row.id}
                                title={`${memberNames.get(row.agent_id) ?? row.agent_id} · ${secretNames.get(row.secret_id ?? "") ?? "Unknown secret"}`}
                                description={`${row.operation} · ${ago(row.created_at)} · Session ${row.session_id}`}
                                meta={<StatusLabel {...RESULT[row.result]} />}
                            />
                        ))}
                    </BlockState>
                </SettingsBox>
            </SettingsGroup>
        </BlockState>
    )
}

type Entry = { id: string; name: string }

type EntryDialogProps<T> = {
    entry?: T
    onSave: (input: object) => Promise<void>
    onClose: () => void
}

type EntryListProps<T extends Entry> = Omit<SecretPageProps, "workspace"> & {
    path: string
    entries: readonly T[]
    noun: "provider" | "secret"
    icon: ReactNode
    emptyDescription: string
    describe: (entry: T) => Pick<SettingsLinkRowProps, "title" | "description" | "status">
    renderDialog: (props: EntryDialogProps<T>) => ReactNode
}

function EntryList<T extends Entry>({
    path,
    entries,
    noun,
    icon,
    emptyDescription,
    describe,
    renderDialog,
    adding,
    addLink,
    onClose,
}: EntryListProps<T>) {
    const { getToken } = useAuthAdapter()
    const [editing, setEditing] = useState<T>()
    const [deleting, setDeleting] = useState<T>()
    const [focusedId, setFocusedId] = useState<string>()
    const focused = entries.find((entry) => entry.id === focusedId)

    const perform = async (entry: T, check: boolean) => {
        try {
            const url = `${path}/${entry.id}`
            await api(check ? "POST" : "DELETE", check ? `${url}/check` : url, undefined, getToken)
            toast.add({ title: check ? `Checked ${entry.name}` : `Deleted ${entry.name}` })
        } catch (error) {
            toast.add({ type: "error", title: apiErrorMessage(error) })
        }
    }
    const commandsFor = (entry: T) => ({
        edit: () => setEditing(entry),
        remove: () => setDeleting(entry),
        check: () => void perform(entry, true),
    })
    usePageCommandContext({ secretEntry: focused ? commandsFor(focused) : undefined })

    return (
        <SettingsGroup
            actions={
                <Button render={addLink} nativeButton={false}>
                    <Plus />
                    Add {noun}
                </Button>
            }
        >
            <SettingsBox>
                {!entries.length && <EmptyState icon={icon} title={`No ${noun}s`} description={emptyDescription} />}
                {entries.map((entry) => {
                    const commands = commandsFor(entry)
                    return (
                        <SettingsLinkRow
                            key={entry.id}
                            {...describe(entry)}
                            icon={icon}
                            link={<button type="button" className="w-full text-left" onClick={commands.edit} />}
                            onFocusChange={(isFocused) => setFocusedId(isFocused ? entry.id : undefined)}
                            getActions={() => commandActions(ACTIONS, { secretEntry: commands })}
                        />
                    )
                })}
            </SettingsBox>
            {(adding || editing) &&
                renderDialog({
                    entry: editing,
                    onClose: () => {
                        setEditing(undefined)
                        if (adding) onClose()
                    },
                    onSave: (input) =>
                        api(editing ? "PATCH" : "POST", editing ? `${path}/${editing.id}` : path, input, getToken),
                })}
            {deleting && (
                <ConfirmDialog
                    open
                    title={`Delete ${describe(deleting).title}?`}
                    description={`This permanently removes the ${noun} from Denrei.`}
                    confirmLabel="Delete"
                    onConfirm={() => void perform(deleting, false)}
                    onOpenChange={(open) => {
                        if (!open) setDeleting(undefined)
                    }}
                />
            )}
        </SettingsGroup>
    )
}
