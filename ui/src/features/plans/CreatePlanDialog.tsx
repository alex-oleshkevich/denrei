import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { FieldServerError, submitApiForm, useApiForm } from "@denrei/kit/components/app/form"
import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Chip } from "@denrei/kit/components/app/pills"
import { toast } from "@denrei/kit/components/ui/toast"
import { useStore } from "@tanstack/react-form"
import { Milestone, TriangleAlert } from "lucide-react"
import { useRef } from "react"
import { ReleasePicker } from "@/features/issues"
import { type ProjectData, ProjectPicker } from "@/features/projects"
import { releaseLabel, useProjectReleases } from "@/features/releases"
import { issuesIn } from "./plan-order"
import type { CreateFromPlanInput, PlanView } from "./plans-data"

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

export type CreatePlanDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    workspace: string
    plan: PlanView
    projects: readonly ProjectData[]
    onCreate: (input: CreateFromPlanInput) => Promise<void>
    onUndo: () => void
}

export function CreatePlanDialog({ open, ...props }: CreatePlanDialogProps) {
    return open ? <CreatePlanForm {...props} /> : null
}

function CreatePlanForm({
    onOpenChange,
    workspace,
    plan,
    projects,
    onCreate,
    onUndo,
}: Omit<CreatePlanDialogProps, "open">) {
    const createButton = useRef<HTMLButtonElement>(null)
    const form = useApiForm({
        defaultValues: { project_id: plan.project?.project_id ?? "", release_id: "" },
        submit: async ({ project_id, release_id }) => {
            await onCreate({ project_id, release_id: release_id || null })
            toast.add({
                title: "Created the epics and issues",
                type: "success",
                actionProps: { children: "Undo", onClick: onUndo },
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

    return (
        <DialogShell
            open
            onOpenChange={onOpenChange}
            crumb={plan.title}
            title="Create epics and issues"
            width={DIALOG_WIDTH_PX}
            initialFocus={createButton}
            onSubmit={() => submitApiForm(form)}
            primary={{
                label: isSubmitting ? "Creating…" : "Create",
                disabled: !project || isSubmitting,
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
            {epics.map(({ plan_item_id, title, drafts }) => (
                <section key={plan_item_id} aria-label={title}>
                    <h3 className="wrap-anywhere mb-1 font-medium text-fg-primary text-ui">{title}</h3>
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
            <form.AppForm>
                <form.FormError />
            </form.AppForm>
        </DialogShell>
    )
}
