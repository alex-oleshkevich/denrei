import { type RenderReference, RichTextView } from "@denrei/editor"
import { CopyButton } from "@denrei/kit/components/app/copy-button"
import { Person } from "@denrei/kit/components/app/people"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { Chip, HueDot } from "@denrei/kit/components/app/pills"
import { Button } from "@denrei/kit/components/ui/button"
import { SheetClose, SheetTitle } from "@denrei/kit/components/ui/sheet"
import { Boxes, Layers, Link2, Maximize2, Rocket, X } from "lucide-react"
import { memo, useMemo, useState } from "react"
import { type IssuePickerKind, usePageCommandContext } from "@/commands"
import type { AppView } from "@/features/apps"
import { releaseStatusLabel } from "@/features/releases/release-parts"
import type { ReleaseView } from "@/features/releases/releases-data"
import { useAgentChange } from "@/lib/live"
import { useFileTransfer } from "@/lib/uploads"
import { AppPicker, appNames } from "./AppPicker"
import { EpicLink } from "./EpicLink"
import { EpicPicker } from "./EpicPicker"
import type { EpicData } from "./epics-data"
import { IssueCriteriaConnected } from "./IssueCriteriaConnected"
import { IssuePropertyPickers } from "./IssuePropertyPickers"
import { issueCommandContext } from "./issue-command-context"
import { PRIORITY_LABELS, PriorityIcon, StatusIcon, TYPE_LABELS, TypeIcon } from "./issue-icons"
import { AVATAR_SIZE, type IssueData, type StatusData } from "./issues-data"
import { LabelsChip } from "./LabelsChip"
import { labelMap, labelsOf, offeredLabels, type WorkspaceLabel } from "./labels-data"
import { ReleaseLink } from "./ReleaseLink"
import { ReleasePicker } from "./ReleasePicker"
import { type IssueChangeHandler, useIssueProperties } from "./use-issue-properties"

const PEEK_PICKERS: readonly IssuePickerKind[] = [
    "status",
    "priority",
    "type",
    "assignee",
    "delegate",
    "reporter",
    "labels",
    "epic",
    "release",
    "apps",
]

export type IssuePeekBodyProps = {
    workspace: string
    projectKey: string
    issueKey: string
    issue: IssueData
    epics: readonly EpicData[]
    releases: readonly ReleaseView[]
    apps: readonly AppView[]
    statuses: readonly StatusData[]
    people: readonly PersonOption[]
    assignable: readonly PersonOption[]
    agents: readonly PersonOption[]
    labels: readonly WorkspaceLabel[]
    onChange: IssueChangeHandler
    renderReference?: RenderReference
    onExpand: () => void
    onDelete?: () => void
}

export const IssuePeekBody = memo(function IssuePeekBody({
    workspace,
    projectKey,
    issueKey,
    issue,
    epics,
    releases,
    apps,
    statuses,
    people,
    assignable,
    agents,
    labels,
    onChange,
    renderReference,
    onExpand,
    onDelete,
}: IssuePeekBodyProps) {
    const { open, setOpen, openChange } = useIssueProperties()
    const change = useAgentChange("issues", issue.issue_id)
    const [isAddingCriterion, setAddingCriterion] = useState(false)
    usePageCommandContext({
        issue: issueCommandContext({
            issue,
            key: issueKey,
            pickers: PEEK_PICKERS,
            openPicker: setOpen,
            addCriterion: () => setAddingCriterion(true),
            onDelete,
        }),
    })
    const { resolveFile } = useFileTransfer(workspace)
    const offered = useMemo(() => offeredLabels(labels, issue.project_id), [labels, issue.project_id])
    const issueLabels = useMemo(() => labelsOf(issue.label_ids, labelMap(labels)), [issue.label_ids, labels])
    const epic = epics.find((candidate) => candidate.epic_id === issue.epic_id)
    const release = releases.find((candidate) => candidate.release_id === issue.release_id)
    const issueApps = appNames(issue.app_ids, apps)
    const status = statuses.find((candidate) => candidate.status_id === issue.status_id)

    return (
        <>
            <header data-keys-pass className="flex h-header shrink-0 items-center gap-2 px-4">
                <StatusIcon status={status} />
                <span className="tabular text-fg-tertiary text-ui">{issueKey}</span>
                <span className="ml-auto flex items-center gap-controls-0.5">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Open issue"
                        title="Open issue"
                        onClick={onExpand}
                    >
                        <Maximize2 />
                    </Button>
                    <CopyButton
                        text={() => `${location.origin}/${workspace}/issue/${issueKey}`}
                        what="issue URL"
                        label="Copy link"
                        icon={<Link2 />}
                    />
                    <SheetClose render={<Button variant="ghost" size="icon-sm" aria-label="Close peek" />}>
                        <X />
                    </SheetClose>
                </span>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-3 pb-10">
                <SheetTitle className="break-words font-semibold text-fg-primary text-title">{issue.title}</SheetTitle>
                <div className="mt-2">
                    <RichTextView
                        markdown={issue.description}
                        renderReference={renderReference}
                        resolveFile={resolveFile}
                        empty={<p className="text-fg-tertiary">No description</p>}
                    />
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-controls-1.5">
                    <IssuePropertyPickers
                        values={issue}
                        statuses={statuses}
                        people={people}
                        assignable={assignable}
                        agents={agents}
                        onChange={onChange}
                        withReporter
                        open={open}
                        onOpenChange={openChange}
                        trigger={(property, { status: current, assignee, delegate, reporter }) => {
                            if (property === "status")
                                return (
                                    <Chip
                                        icon={<StatusIcon status={current} />}
                                        label={current?.name ?? "Status"}
                                        change={change}
                                        changeValue={issue.status_id}
                                    />
                                )
                            if (property === "priority")
                                return (
                                    <Chip
                                        icon={<PriorityIcon priority={issue.priority} />}
                                        label={PRIORITY_LABELS[issue.priority]}
                                        change={change}
                                        changeValue={issue.priority}
                                    />
                                )
                            if (property === "type")
                                return (
                                    <Chip
                                        icon={<TypeIcon type={issue.type} />}
                                        label={TYPE_LABELS[issue.type]}
                                        change={change}
                                        changeValue={issue.type}
                                    />
                                )
                            if (property === "delegate")
                                return (
                                    <Chip
                                        icon={<Person person={delegate} size={AVATAR_SIZE} />}
                                        label={delegate?.name ?? "Delegate"}
                                        change={change}
                                        changeValue={issue.delegate_id}
                                    />
                                )
                            const person = property === "assignee" ? assignee : reporter
                            const fallback = property === "assignee" ? "Unassigned" : "Reporter"
                            return (
                                <Chip
                                    icon={<Person person={person} size={AVATAR_SIZE} />}
                                    label={
                                        person
                                            ? property === "reporter"
                                                ? `Reported by ${person.name}`
                                                : person.name
                                            : fallback
                                    }
                                    change={change}
                                    changeValue={property === "assignee" ? issue.assignee_id : issue.reporter_id}
                                />
                            )
                        }}
                    />
                    <span className="flex items-center">
                        <EpicPicker
                            value={issue.epic_id}
                            epics={epics}
                            onChange={(epic_id) => onChange({ epic_id })}
                            open={open === "epic"}
                            onOpenChange={openChange("epic")}
                        >
                            <Chip
                                icon={epic ? <HueDot hue={epic.hue} /> : <Layers className="text-fg-tertiary" />}
                                label={epic?.title ?? "Epic"}
                                title={epic?.title}
                                change={change}
                                changeValue={issue.epic_id}
                            />
                        </EpicPicker>
                        {epic && <EpicLink workspace={workspace} projectKey={projectKey} epic_id={epic.epic_id} />}
                    </span>
                    <AppPicker
                        value={issue.app_ids}
                        apps={apps}
                        onChange={(app_ids) => onChange({ app_ids })}
                        open={open === "apps"}
                        onOpenChange={openChange("apps")}
                    >
                        <Chip
                            icon={<Boxes className={issueApps ? undefined : "text-fg-tertiary"} />}
                            label={issueApps || "Apps"}
                            title={issueApps || undefined}
                            change={change}
                            changeValue={issue.app_ids.join()}
                        />
                    </AppPicker>
                    <span className="flex items-center">
                        <ReleasePicker
                            value={issue.release_id}
                            releases={releases}
                            onChange={(release_id) => onChange({ release_id })}
                            open={open === "release"}
                            onOpenChange={openChange("release")}
                        >
                            <Chip
                                icon={
                                    release ? (
                                        <StatusIcon status={release.status} />
                                    ) : (
                                        <Rocket className="text-fg-tertiary" />
                                    )
                                }
                                label={release ? releaseStatusLabel(release) : "Release"}
                                title={release && releaseStatusLabel(release)}
                                change={change}
                                changeValue={issue.release_id}
                            />
                        </ReleasePicker>
                        {release && (
                            <ReleaseLink
                                workspace={workspace}
                                projectKey={projectKey}
                                release_id={release.release_id}
                            />
                        )}
                    </span>
                    <LabelsChip
                        workspace={workspace}
                        labels={offered}
                        picked={issueLabels}
                        onChange={(label_ids) => onChange({ label_ids })}
                        change={change}
                        open={open === "labels"}
                        onOpenChange={openChange("labels")}
                    />
                </div>
                {!issue.deleted_at && (
                    <IssueCriteriaConnected
                        workspace={workspace}
                        project_id={issue.project_id}
                        issue_id={issue.issue_id}
                        issueKey={issueKey}
                        isAdding={isAddingCriterion}
                        onAddingChange={setAddingCriterion}
                    />
                )}
            </div>
        </>
    )
})
