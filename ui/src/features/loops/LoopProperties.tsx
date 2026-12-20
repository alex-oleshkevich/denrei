import { hueFor, InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Person } from "@denrei/kit/components/app/people"
import { type PersonOption, PersonPicker, RecurrencePicker } from "@denrei/kit/components/app/pickers"
import { PropGroup, PropRow } from "@denrei/kit/components/app/properties"
import { Switch } from "@denrei/kit/components/ui/switch"
import { describeRecurrence, formatRunTime, fromRRule, toRRule } from "@denrei/kit/lib/recurrence"
import { Link } from "@tanstack/react-router"
import { FolderOpen, Power, Repeat2 } from "lucide-react"
import { memo, type ReactNode, useMemo } from "react"
import type { LoopPickerKind } from "@/commands"
import { type ProjectData, ProjectPicker } from "@/features/projects"
import { type AgentChoice, type AgentsState, agentPerson } from "@/features/sessions"
import type { LoopChange, LoopView, PreviewRequest } from "./loops-data"
import { RunsAsPicker, runsAsHint, runsAsName } from "./RunsAsPicker"

const AVATAR_SIZE = 16
const readOnlyRow = "disabled:hover:bg-transparent disabled:hover:text-fg-secondary"

export type LoopFieldErrors = Partial<Record<keyof LoopChange, string>>

export type LoopPropertiesProps = {
    loop: LoopView
    workspace: string
    timeZone: string
    canEdit: boolean
    canChangeOwner: boolean
    agents: readonly AgentChoice[]
    agentsState: AgentsState
    onRetryAgents: () => void
    projects: readonly ProjectData[]
    people: readonly PersonOption[]
    errors: LoopFieldErrors
    upcomingRuns?: Date[]
    previewError?: string
    onPreview: (request?: PreviewRequest) => void
    onChange: (change: LoopChange) => void
    open?: LoopPickerKind | null
    onOpenChange?: (picker: LoopPickerKind) => (next: boolean) => void
}

type NoteProps = { children: ReactNode }

function Note({ children }: NoteProps) {
    return <p className="px-2 pb-1 text-fg-tertiary text-meta">{children}</p>
}

const errorNote = (error: string | undefined) =>
    error && (
        <p role="alert" className="px-2 pb-1 text-error text-meta">
            {error}
        </p>
    )

export const LoopProperties = memo(function LoopProperties({
    loop,
    workspace,
    timeZone,
    canEdit,
    canChangeOwner,
    agents,
    agentsState,
    onRetryAgents,
    projects,
    people,
    errors,
    upcomingRuns,
    previewError,
    onPreview,
    onChange,
    open,
    onOpenChange,
}: LoopPropertiesProps) {
    const recurrence = useMemo(() => fromRRule(loop.recurrence), [loop.recurrence])
    const agentId = loop.agent?.user_id ?? ""
    const agentName = runsAsName(agents, agentsState, agentId) ?? loop.agent?.name
    const owner = people.find((person) => person.id === loop.owner.user_id) ?? {
        id: loop.owner.user_id,
        name: loop.owner.name,
        hue: hueFor(loop.owner.user_id),
    }
    const runsAsHelp = runsAsHint(workspace, agentsState, onRetryAgents, agents, agentId)
    const nextRun = loop.enabled ? upcomingRuns?.[0] : undefined
    const pickerProps = (picker: LoopPickerKind) => ({
        open: onOpenChange ? open === picker : undefined,
        onOpenChange: onOpenChange?.(picker),
    })

    return (
        <PropGroup title={<span className="@max-5xl/panel:sr-only">Properties</span>}>
            <PropRow render={<div />} icon={<Power />} className="hover:bg-transparent hover:text-fg-secondary">
                <span className="flex items-center justify-between gap-2">
                    {loop.enabled ? "On" : "Off"}
                    <Switch
                        size="sm"
                        checked={loop.enabled}
                        disabled={!canEdit}
                        onCheckedChange={(enabled) => onChange({ enabled })}
                        aria-label="On"
                    />
                </span>
            </PropRow>
            {errorNote(errors.enabled) ?? (
                <Note>{loop.enabled ? "Runs on its schedule." : "Runs only when you run it."}</Note>
            )}

            <RunsAsPicker
                agents={agents}
                value={agentId}
                {...pickerProps("agent")}
                onChange={(agent_id) => onChange({ agent_id: agent_id || null })}
            >
                <PropRow
                    disabled={!canEdit}
                    className={readOnlyRow}
                    icon={
                        <Person person={agentName ? agentPerson(agentId, agentName) : undefined} size={AVATAR_SIZE} />
                    }
                >
                    <span className="sr-only">Runs as: </span>
                    {agentName ?? <span className="text-fg-tertiary">No agent</span>}
                </PropRow>
            </RunsAsPicker>
            {errorNote(errors.agent_id) ?? (runsAsHelp && <Note>{runsAsHelp}</Note>)}

            <ProjectPicker
                projects={projects}
                noneLabel="No project"
                value={loop.project?.project_id ?? ""}
                {...pickerProps("project")}
                onChange={(project_id) => onChange({ project_id: project_id || null })}
            >
                <PropRow
                    disabled={!canEdit}
                    className={readOnlyRow}
                    icon={
                        loop.project ? <InitialMark name={loop.project.name} hue={loop.project.hue} /> : <FolderOpen />
                    }
                >
                    <span className="sr-only">Project: </span>
                    {loop.project?.name ?? <span className="text-fg-tertiary">No project</span>}
                </PropRow>
            </ProjectPicker>
            {errorNote(errors.project_id)}

            <PersonPicker
                people={people}
                value={loop.owner.user_id}
                noneLabel={null}
                placeholder="Change owner…"
                hotkey=""
                {...pickerProps("owner")}
                onChange={(owner_id) => owner_id && onChange({ owner_id })}
            >
                <PropRow
                    disabled={!canChangeOwner}
                    className={readOnlyRow}
                    icon={<Person person={owner} size={AVATAR_SIZE} />}
                >
                    <span className="sr-only">Owner: </span>
                    {owner.name}
                </PropRow>
            </PersonPicker>
            {errorNote(errors.owner_id)}

            <RecurrencePicker
                value={recurrence}
                startsOn={loop.starts_on}
                onChange={(next, starts_on) => onChange({ recurrence: toRRule(next), starts_on })}
                upcomingRuns={upcomingRuns}
                previewError={previewError}
                onPreview={(draft) =>
                    onPreview(draft && { recurrence: toRRule(draft.value), starts_on: draft.startsOn })
                }
                timeZone={timeZone}
                {...pickerProps("recurrence")}
            >
                <PropRow disabled={!canEdit} className={readOnlyRow} icon={<Repeat2 />}>
                    <span className="sr-only">Repeat: </span>
                    {describeRecurrence(recurrence)}
                </PropRow>
            </RecurrencePicker>
            {errorNote(errors.recurrence ?? errors.starts_on) ?? (
                <Note>
                    {nextRun && <>Next {formatRunTime(nextRun, timeZone)} · </>}
                    <Link
                        to="/$workspace/settings/workspace"
                        params={{ workspace }}
                        className="underline-offset-2 hover:text-fg-secondary hover:underline"
                    >
                        Times in {timeZone}
                    </Link>
                </Note>
            )}
        </PropGroup>
    )
})
