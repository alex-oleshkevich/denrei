import { ChangeItem, CORNER_BADGE, useAgentMotion, useLeaving } from "@denrei/kit/components/app/agent-change"
import { Person } from "@denrei/kit/components/app/people"
import { LabelPicker, type PersonOption } from "@denrei/kit/components/app/pickers"
import { HueDot, LabelPill } from "@denrei/kit/components/app/pills"
import { PropGroup, PropRow, usePropStrip } from "@denrei/kit/components/app/properties"
import { cn } from "@denrei/kit/lib/utils"
import { Boxes, CornerLeftUp, Layers, Plus, Rocket } from "lucide-react"
import { memo, type ReactNode, useMemo } from "react"
import type { AppView } from "@/features/apps"
import { releaseStatusLabel } from "@/features/releases/release-parts"
import type { ReleaseView } from "@/features/releases/releases-data"
import { useAgentChange } from "@/lib/live"
import { AppPicker, appNames } from "./AppPicker"
import { EpicLink } from "./EpicLink"
import { EpicPicker } from "./EpicPicker"
import type { EpicData } from "./epics-data"
import { IssuePicker } from "./IssuePicker"
import { IssuePropertyPickers, ReporterPicker } from "./IssuePropertyPickers"
import { issueKey } from "./issue-format"
import { PRIORITY_LABELS, PriorityIcon, StatusIcon, TYPE_LABELS, TypeIcon } from "./issue-icons"
import { AVATAR_SIZE, type IssueData, type StatusData } from "./issues-data"
import { labelMap, labelsOf, offeredLabels, useCreateLabel, type WorkspaceLabel } from "./labels-data"
import { ReleaseLink } from "./ReleaseLink"
import { ReleasePicker } from "./ReleasePicker"
import type { IssueChangeHandler, PropertyPicker } from "./use-issue-properties"

const CHIP_PICKERS: readonly PropertyPicker[] = ["status", "priority", "assignee"]

const labelKey = (label: WorkspaceLabel) => label.label_id

export type IssuePropertiesProps = {
    workspace: string
    issue: IssueData
    projectKey: string
    issues: readonly IssueData[]
    epics: readonly EpicData[]
    releases: readonly ReleaseView[]
    apps: readonly AppView[]
    statuses: readonly StatusData[]
    people: readonly PersonOption[]
    assignable: readonly PersonOption[]
    agents: readonly PersonOption[]
    labels: readonly WorkspaceLabel[]
    onChange: IssueChangeHandler
    open: PropertyPicker | null
    onOpenChange: (picker: PropertyPicker) => (next: boolean) => void
    children?: ReactNode
}

export const IssueProperties = memo(function IssueProperties({
    workspace,
    issue,
    projectKey,
    issues,
    epics,
    releases,
    apps,
    statuses,
    people,
    assignable,
    agents,
    labels,
    onChange,
    open,
    onOpenChange,
    children,
}: IssuePropertiesProps) {
    const strip = usePropStrip()
    const change = useAgentChange("issues", issue.issue_id)
    const reporter = people.find((person) => person.id === issue.reporter_id)
    const offered = useMemo(() => offeredLabels(labels, issue.project_id), [labels, issue.project_id])
    const issueLabels = useMemo(() => labelsOf(issue.label_ids, labelMap(labels)), [issue.label_ids, labels])
    const shownLabels = useLeaving(issueLabels, labelKey, change)
    const labelMotion = useAgentMotion(issue.label_ids.join(), change, CORNER_BADGE)
    const onChangeLabels = (label_ids: string[]) => onChange({ label_ids })
    const onCreateLabel = useCreateLabel(workspace, offered, issue.label_ids, onChangeLabels)
    const parent = issues.find((candidate) => candidate.issue_id === issue.parent_id)
    const epic = epics.find((candidate) => candidate.epic_id === issue.epic_id)
    const release = releases.find((candidate) => candidate.release_id === issue.release_id)
    const issueApps = appNames(issue.app_ids, apps)
    const unavailableParents = useMemo(() => {
        const unavailable = [issue.issue_id]
        for (const id of unavailable) {
            for (const candidate of issues) if (candidate.parent_id === id) unavailable.push(candidate.issue_id)
        }
        return unavailable
    }, [issues, issue.issue_id])

    return (
        <>
            <PropGroup title={<span className="@max-5xl/panel:sr-only">Properties</span>}>
                <IssuePropertyPickers
                    values={issue}
                    statuses={statuses}
                    people={people}
                    assignable={assignable}
                    agents={agents}
                    onChange={onChange}
                    open={open}
                    onOpenChange={onOpenChange}
                    only={strip ? CHIP_PICKERS : undefined}
                    trigger={(property, { status, assignee, delegate }) => {
                        if (property === "status")
                            return (
                                <PropRow
                                    label="Status"
                                    icon={<StatusIcon status={status} />}
                                    change={change}
                                    changeValue={issue.status_id}
                                >
                                    {status?.name ?? "None"}
                                </PropRow>
                            )
                        if (property === "priority")
                            return (
                                <PropRow
                                    label="Priority"
                                    icon={<PriorityIcon priority={issue.priority} />}
                                    change={change}
                                    changeValue={issue.priority}
                                >
                                    {PRIORITY_LABELS[issue.priority]}
                                </PropRow>
                            )
                        if (property === "type")
                            return (
                                <PropRow
                                    label="Type"
                                    icon={<TypeIcon type={issue.type} />}
                                    change={change}
                                    changeValue={issue.type}
                                >
                                    {TYPE_LABELS[issue.type]}
                                </PropRow>
                            )
                        if (property === "delegate")
                            return (
                                <PropRow
                                    label="Delegate"
                                    emptyText="Delegate"
                                    icon={<Person person={delegate} size={AVATAR_SIZE} />}
                                    change={change}
                                    changeValue={issue.delegate_id}
                                >
                                    {delegate?.name}
                                </PropRow>
                            )
                        return (
                            <PropRow
                                label="Assignee"
                                emptyText="Assign"
                                icon={<Person person={assignee} size={AVATAR_SIZE} />}
                                change={change}
                                changeValue={issue.assignee_id}
                            >
                                {assignee?.name}
                            </PropRow>
                        )
                    }}
                />
            </PropGroup>

            {!strip && (
                <>
                    <PropGroup title="Reporter">
                        <ReporterPicker
                            value={issue.reporter_id}
                            people={assignable}
                            onChange={(reporter_id) => onChange({ reporter_id })}
                            open={open === "reporter"}
                            onOpenChange={onOpenChange("reporter")}
                        >
                            <PropRow
                                icon={<Person person={reporter} size={AVATAR_SIZE} />}
                                change={change}
                                changeValue={issue.reporter_id}
                            >
                                {reporter?.name ?? <span className="text-fg-tertiary">Unknown</span>}
                            </PropRow>
                        </ReporterPicker>
                    </PropGroup>

                    <PropGroup title="Parent">
                        <IssuePicker
                            projectKey={projectKey}
                            issues={issues}
                            excludedIds={unavailableParents}
                            selectedId={issue.parent_id}
                            placeholder="Set parent…"
                            noneLabel="No parent"
                            onSelect={(parent_id) => onChange({ parent_id })}
                            open={open === "parent"}
                            onOpenChange={onOpenChange("parent")}
                        >
                            <PropRow
                                icon={<CornerLeftUp className="size-3.5" />}
                                change={change}
                                changeValue={issue.parent_id}
                            >
                                {parent ? (
                                    `${issueKey({ key: projectKey }, parent)} ${parent.title}`
                                ) : (
                                    <span className="text-fg-tertiary">None</span>
                                )}
                            </PropRow>
                        </IssuePicker>
                    </PropGroup>

                    <PropGroup
                        title="Epic"
                        action={
                            epic && <EpicLink workspace={workspace} projectKey={projectKey} epic_id={epic.epic_id} />
                        }
                    >
                        <EpicPicker
                            value={issue.epic_id}
                            epics={epics}
                            onChange={(epic_id) => onChange({ epic_id })}
                            open={open === "epic"}
                            onOpenChange={onOpenChange("epic")}
                        >
                            <PropRow
                                icon={epic ? <HueDot hue={epic.hue} /> : <Layers />}
                                title={epic?.title}
                                change={change}
                                changeValue={issue.epic_id}
                            >
                                {epic ? epic.title : <span className="text-fg-tertiary">No epic</span>}
                            </PropRow>
                        </EpicPicker>
                    </PropGroup>

                    <PropGroup title="Apps">
                        <AppPicker
                            value={issue.app_ids}
                            apps={apps}
                            onChange={(app_ids) => onChange({ app_ids })}
                            open={open === "apps"}
                            onOpenChange={onOpenChange("apps")}
                        >
                            <PropRow
                                icon={<Boxes />}
                                title={issueApps || undefined}
                                change={change}
                                changeValue={issue.app_ids.join()}
                            >
                                {issueApps || <span className="text-fg-tertiary">No apps</span>}
                            </PropRow>
                        </AppPicker>
                    </PropGroup>

                    <PropGroup
                        title="Release"
                        action={
                            release && (
                                <ReleaseLink
                                    workspace={workspace}
                                    projectKey={projectKey}
                                    release_id={release.release_id}
                                />
                            )
                        }
                    >
                        <ReleasePicker
                            value={issue.release_id}
                            releases={releases}
                            onChange={(release_id) => onChange({ release_id })}
                            open={open === "release"}
                            onOpenChange={onOpenChange("release")}
                        >
                            <PropRow
                                icon={release ? <StatusIcon status={release.status} /> : <Rocket />}
                                title={release && releaseStatusLabel(release)}
                                change={change}
                                changeValue={issue.release_id}
                            >
                                {release ? (
                                    releaseStatusLabel(release)
                                ) : (
                                    <span className="text-fg-tertiary">No release</span>
                                )}
                            </PropRow>
                        </ReleasePicker>
                    </PropGroup>
                </>
            )}

            <PropGroup title="Labels">
                <LabelPicker
                    value={issue.label_ids}
                    labels={offered}
                    onChange={onChangeLabels}
                    onCreate={onCreateLabel}
                    placeholder="Change labels…"
                    title="Labels"
                    open={open === "labels"}
                    onOpenChange={onOpenChange("labels")}
                >
                    <button
                        type="button"
                        className={cn(
                            "relative flex flex-wrap items-center gap-1.5 rounded-md px-2 py-0.5 text-left transition-colors duration-150 hover:bg-band hover:duration-0 aria-expanded:bg-band",
                            strip
                                ? "press-shrink min-h-touch rounded-full border border-line-secondary px-3 max-md:min-h-control"
                                : "press-row",
                            labelMotion.className,
                        )}
                    >
                        {labelMotion.badge}
                        <span className={cn("font-medium text-fg-tertiary text-ui", !strip && "sr-only")}>
                            {strip ? "Labels" : issueLabels.length ? "Labels: " : "Add label"}
                        </span>
                        {shownLabels.items.map((label) => (
                            <ChangeItem
                                key={label.label_id}
                                change={change}
                                isLeaving={shownLabels.leavingKeys.has(label.label_id)}
                            >
                                <LabelPill name={label.name} hue={label.hue} />
                            </ChangeItem>
                        ))}
                        <span className="grid size-5 place-items-center rounded-full text-fg-tertiary">
                            <Plus className="size-3.5" />
                        </span>
                    </button>
                </LabelPicker>
            </PropGroup>

            {children}
        </>
    )
})
