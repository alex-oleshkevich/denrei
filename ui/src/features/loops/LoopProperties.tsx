import { hueFor, InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Person } from "@denrei/kit/components/app/people"
import { type PersonOption, PersonPicker } from "@denrei/kit/components/app/pickers"
import { PropGroup, PropRow } from "@denrei/kit/components/app/properties"
import { FieldError } from "@denrei/kit/components/ui/field"
import { Switch } from "@denrei/kit/components/ui/switch"
import { describeRecurrence, formatRunTime, fromRRule, zoneName } from "@denrei/kit/lib/recurrence"
import { Link } from "@tanstack/react-router"
import { FolderOpen, Power, Repeat2 } from "lucide-react"
import { memo, type ReactNode } from "react"
import type { LoopPickerKind } from "@/commands"
import { type ProjectData, ProjectPicker } from "@/features/projects"
import { type AgentChoice, type AgentsState, agentPerson } from "@/features/sessions"
import { LoopRepeatPicker } from "./LoopRepeatPicker"
import type { LoopChange, LoopView } from "./loops-data"
import { RunsAsPicker, runsAsHint, runsAsName } from "./RunsAsPicker"

const AVATAR_SIZE = 16

export type LoopFieldErrors = Partial<Record<keyof LoopChange, string>>

export type LoopPropertiesProps = {
    loop: LoopView
    workspace: string
    timeZone?: string
    canEdit: boolean
    canChangeOwner: boolean
    agents: readonly AgentChoice[]
    agentsState: AgentsState
    onRetryAgents: () => void
    projects: readonly ProjectData[]
    people: readonly PersonOption[]
    errors: LoopFieldErrors
    onChange: (change: LoopChange) => Promise<boolean>
    onEnabledChange: (enabled: boolean) => void
    open?: LoopPickerKind | null
    onOpenChange?: (picker: LoopPickerKind) => (next: boolean) => void
}

type NoteProps = { children: ReactNode }

function Note({ children }: NoteProps) {
    return <p className="px-2 pb-1 text-fg-tertiary text-meta">{children}</p>
}

const errorNote = (error: string | undefined) => error && <FieldError className="px-2 pb-1">{error}</FieldError>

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
    onChange,
    onEnabledChange,
    open,
    onOpenChange,
}: LoopPropertiesProps) {
    const agentId = loop.agent?.user_id ?? ""
    const agentName = runsAsName(agents, agentsState, agentId) ?? loop.agent?.name
    const owner = people.find((person) => person.id === loop.owner.user_id) ?? {
        id: loop.owner.user_id,
        name: loop.owner.name,
        hue: hueFor(loop.owner.user_id),
    }
    const runsAsHelp = runsAsHint(agentsState, onRetryAgents, agents, agentId)
    const nextRun = loop.enabled ? loop.next_run_at : null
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
                        onCheckedChange={onEnabledChange}
                        aria-label="On"
                    />
                </span>
            </PropRow>

            <RunsAsPicker
                agents={agents}
                value={agentId}
                {...pickerProps("agent")}
                onChange={(agent_id) => onChange({ agent_id: agent_id || null })}
            >
                <PropRow
                    disabled={!canEdit}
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
                <PropRow disabled={!canChangeOwner} icon={<Person person={owner} size={AVATAR_SIZE} />}>
                    <span className="sr-only">Owner: </span>
                    {owner.name}
                </PropRow>
            </PersonPicker>
            {errorNote(errors.owner_id)}

            <LoopRepeatPicker
                workspace={workspace}
                timeZone={timeZone}
                recurrence={loop.recurrence}
                startsOn={loop.starts_on}
                savedRuns={loop.upcoming_runs}
                onChange={onChange}
                {...pickerProps("recurrence")}
            >
                <PropRow disabled={!canEdit || !timeZone} icon={<Repeat2 />}>
                    <span className="sr-only">Repeat: </span>
                    {describeRecurrence(fromRRule(loop.recurrence))}
                </PropRow>
            </LoopRepeatPicker>
            {errorNote(errors.recurrence ?? errors.starts_on) ??
                (timeZone && (
                    <Note>
                        {nextRun && <>Next {formatRunTime(new Date(nextRun), timeZone)} · </>}
                        <Link
                            to="/$workspace/settings/workspace"
                            params={{ workspace }}
                            className="underline-offset-2 hover:text-fg-secondary hover:underline"
                        >
                            Times in {zoneName(timeZone)}
                        </Link>
                    </Note>
                ))}
        </PropGroup>
    )
})
