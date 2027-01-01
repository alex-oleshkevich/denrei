import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { FieldServerError, submitApiForm, useApiForm } from "@denrei/kit/components/app/form"
import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Chip } from "@denrei/kit/components/app/pills"
import { Checkbox } from "@denrei/kit/components/app/settings/controls"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { useStore } from "@tanstack/react-form"
import { Milestone, TriangleAlert } from "lucide-react"
import { useRef, useState } from "react"
import { ReleasePicker } from "@/features/issues"
import { type ProjectData, ProjectPicker } from "@/features/projects"
import { releaseLabel, useProjectReleases } from "@/features/releases"
import { ApiError, apiErrorMessage } from "@/lib/api"
import type { PlanFact } from "./facts/facts-data"
import { issuesIn } from "./plan-order"
import type { CreateBatch, CreateFromPlanInput, PlanIssue, PlanView } from "./plans-data"

const DIALOG_WIDTH_PX = 560

type ReleaseChipProps = {
    workspace: string
    projectId: string
    value: string
    onChange: (release_id: string) => void
}

function ReleaseChip({ workspace, projectId, value, onChange }: ReleaseChipProps) {
    const { releases } = useProjectReleases(workspace, projectId)
    const release = releases.find(({ release_id }) => release_id === value)
    return (
        <ReleasePicker releases={releases} value={value || null} onChange={(next) => onChange(next ?? "")}>
            <Chip icon={<Milestone />} label={release ? releaseLabel(release) : "Release"} />
        </ReleasePicker>
    )
}

/** Each issue of Now with an issue of Later that it waits for. */
function waitsForLater(issues: readonly PlanIssue[]) {
    const drafts = issues.filter(({ issue }) => issue === null)
    return drafts
        .filter(({ is_later }) => !is_later)
        .flatMap((waiting) =>
            drafts
                .filter(({ plan_item_id, is_later }) => is_later && waiting.blocked_by.includes(plan_item_id))
                .map((blocker) => ({ waiting, blocker })),
        )
}

type DecisionsProps = {
    decisions: readonly PlanFact[]
    picked: ReadonlySet<string>
    onPick: (picked: ReadonlySet<string>) => void
}

function Decisions({ decisions, picked, onPick }: DecisionsProps) {
    const toggle = (plan_item_id: string, isPicked: boolean) => {
        const next = new Set(picked)
        if (isPicked) next.add(plan_item_id)
        else next.delete(plan_item_id)
        onPick(next)
    }

    return (
        <section aria-label="Decisions">
            <h3 className="mb-1 font-medium text-fg-primary text-ui">Save as project memory</h3>
            <ul>
                {decisions.map(({ plan_item_id, text }) => (
                    <li key={plan_item_id}>
                        {/* biome-ignore lint/a11y/noLabelWithoutControl: Base UI renders the control inside the label */}
                        <label className="press-row flex items-start gap-2 py-1 text-ui max-md:min-h-touch">
                            <Checkbox
                                label={text}
                                checked={picked.has(plan_item_id)}
                                onChange={(isPicked) => toggle(plan_item_id, isPicked)}
                                className="mt-0.5"
                            />
                            <span className="wrap-anywhere min-w-0">{text}</span>
                        </label>
                    </li>
                ))}
            </ul>
        </section>
    )
}

export type CreatePlanDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    workspace: string
    plan: PlanView
    projects: readonly ProjectData[]
    /** The facts of the plan, for its open questions and decisions. */
    facts: readonly PlanFact[]
    onMoveToNow: (plan_item_id: string) => void
    onCreate: (input: CreateFromPlanInput) => Promise<CreateBatch>
    onUndo: (batch: number) => void
}

export function CreatePlanDialog({ open, ...props }: CreatePlanDialogProps) {
    return open ? <CreatePlanForm {...props} /> : null
}

function CreatePlanForm({
    onOpenChange,
    workspace,
    plan,
    projects,
    facts,
    onMoveToNow,
    onCreate,
    onUndo,
}: Omit<CreatePlanDialogProps, "open">) {
    const createButton = useRef<HTMLButtonElement>(null)
    const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
    const questions = facts.filter(({ kind }) => kind === "question")
    const decisions = facts.filter(({ kind, is_saved_as_memory }) => kind === "decision" && !is_saved_as_memory)

    const create = async (input: CreateFromPlanInput) => {
        try {
            return await onCreate(input)
        } catch (failure) {
            // The form shows the errors of its two fields only, so any other one becomes its own error.
            const isOfAField = failure instanceof ApiError && (failure.fields.project_id ?? failure.fields.release_id)
            if (failure instanceof ApiError && !isOfAField) throw new ApiError(failure.status, apiErrorMessage(failure))
            throw failure
        }
    }

    const form = useApiForm({
        defaultValues: { project_id: plan.project?.project_id ?? "", release_id: "" },
        submit: async ({ project_id, release_id }) => {
            const batch = await create({
                project_id,
                release_id: release_id || null,
                memory_fact_ids: decisions.map((fact) => fact.plan_item_id).filter((id) => picked.has(id)),
            })
            toast.add({
                title: batch === null ? "Nothing was left to create" : "Plan submitted",
                type: "success",
                actionProps: batch === null ? undefined : { children: "Undo", onClick: () => onUndo(batch) },
            })
            onOpenChange(false)
        },
    })
    const isSubmitting = useStore(form.store, (state) => state.isSubmitting)
    const projectId = useStore(form.store, (state) => state.values.project_id)
    const project = projects.find((candidate) => candidate.project_id === projectId)
    const epics = plan.epics
        .map((epic) => ({
            ...epic,
            drafts: issuesIn(plan, epic.plan_item_id, false).filter(({ issue }) => issue === null),
        }))
        .filter(({ drafts }) => drafts.length > 0)
    const canCreate = Boolean(project) && !isSubmitting && epics.length > 0

    return (
        <DialogShell
            open
            onOpenChange={onOpenChange}
            crumb={plan.title}
            title="Create epics and issues"
            width={DIALOG_WIDTH_PX}
            initialFocus={canCreate ? createButton : undefined}
            onSubmit={() => submitApiForm(form)}
            primary={{
                label: isSubmitting ? "Creating…" : "Create",
                disabled: !canCreate,
                ref: createButton,
            }}
        >
            <div className="flex flex-wrap items-center gap-1.5">
                <form.AppField name="project_id">
                    {(field) => (
                        <ProjectPicker
                            projects={projects}
                            value={projectId}
                            onChange={(next) => {
                                field.handleChange(next)
                                form.setFieldValue("release_id", "")
                            }}
                        >
                            <Chip
                                // The issues that exist and the picked epics stay in their project.
                                disabled={plan.is_created || plan.epics.some(({ epic }) => epic !== null)}
                                icon={project && <InitialMark name={project.name} hue={project.hue} />}
                                label={project?.name ?? "Choose a project"}
                            />
                        </ProjectPicker>
                    )}
                </form.AppField>
                {project && (
                    <form.AppField name="release_id">
                        {(field) => (
                            <ReleaseChip
                                workspace={workspace}
                                projectId={project.project_id}
                                value={field.state.value}
                                onChange={field.handleChange}
                            />
                        )}
                    </form.AppField>
                )}
            </div>
            <FieldServerError form={form} name="project_id" />
            <FieldServerError form={form} name="release_id" />
            {epics.length === 0 && (
                <p className="text-fg-tertiary text-ui">There are no issues ready to create.</p>
            )}
            {epics.map(({ plan_item_id, title, epic, drafts }) => (
                <section key={plan_item_id} aria-label={title}>
                    <h3 className="wrap-anywhere font-medium text-fg-primary text-ui">{title}</h3>
                    <p className="mb-1 text-fg-tertiary text-ui">{epic ? "Existing epic" : "New epic"}</p>
                    <ul>
                        {drafts.map((issue) => (
                            <li key={issue.plan_item_id} className="flex items-start gap-3 py-1 text-ui">
                                <span className="wrap-anywhere min-w-0 flex-1">{issue.title}</span>
                                {issue.criteria.length === 0 && (
                                    <span className="flex shrink-0 items-center gap-1 text-meta">
                                        <TriangleAlert aria-hidden className="size-3.5 text-hue-amber-solid" />
                                        No criteria
                                    </span>
                                )}
                            </li>
                        ))}
                    </ul>
                </section>
            ))}
            {plan.issues.some(({ is_later }) => is_later) && (
                <p className="text-fg-tertiary text-ui">Issues in Later stay in the plan.</p>
            )}
            {waitsForLater(plan.issues).map(({ waiting, blocker }) => (
                <div key={`${waiting.plan_item_id}:${blocker.plan_item_id}`} className="flex items-start gap-2 text-ui">
                    <TriangleAlert aria-hidden className="mt-1 size-3.5 shrink-0 text-hue-amber-solid" />
                    <p className="wrap-anywhere min-w-0 flex-1">
                        “{waiting.title}” waits for “{blocker.title}”, which is in Later.
                    </p>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Move ${blocker.title} to Now`}
                        onClick={() => onMoveToNow(blocker.plan_item_id)}
                    >
                        Move to Now
                    </Button>
                </div>
            ))}
            {questions.length > 0 && (
                <section aria-label="Unanswered questions">
                    <h3 className="mb-1 font-medium text-fg-primary text-ui">Unanswered questions</h3>
                    <ul>
                        {questions.map(({ plan_item_id, text }) => (
                            <li key={plan_item_id} className="wrap-anywhere py-1 text-ui">
                                {text}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            {decisions.length > 0 && <Decisions decisions={decisions} picked={picked} onPick={setPicked} />}
            <form.AppForm>
                <form.FormError />
            </form.AppForm>
        </DialogShell>
    )
}
