import { DocumentEditor } from "@denrei/editor"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { submitApiForm, useApiForm } from "@denrei/kit/components/app/form"
import { HuePicker } from "@denrei/kit/components/app/hue-picker"
import { type Hue, InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Person } from "@denrei/kit/components/app/people"
import { DatePicker, type PersonOption, PersonPicker } from "@denrei/kit/components/app/pickers"
import { Chip } from "@denrei/kit/components/app/pills"
import { Field } from "@denrei/kit/components/app/settings/controls"
import { toast } from "@denrei/kit/components/ui/toast"
import { useStore } from "@tanstack/react-form"
import { CalendarDays, CalendarRange } from "lucide-react"
import { useRef } from "react"
import type { EpicData, EpicInput } from "@/features/issues"
import { type ProjectData, ProjectPicker } from "@/features/projects"

const DIALOG_WIDTH_PX = 640
const MAX_TITLE_LENGTH = 255

type EpicDraft = {
    title: string
    description: string
    hue: Hue
    lead_id: string
    start_date: string
    target_date: string
}

export type NewEpicDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    projects: readonly ProjectData[]
    projectId: string
    onProjectChange: (projectId: string) => void
    assignable: readonly PersonOption[]
    onCreate: (input: EpicInput) => Promise<EpicData>
    onOpenEpic: (epic_id: string) => void
}

const shortDate = (iso: string) =>
    new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })

export function NewEpicDialog({ open, ...props }: NewEpicDialogProps) {
    return open ? <NewEpicForm {...props} /> : null
}

function NewEpicForm({
    onOpenChange,
    projects,
    projectId,
    onProjectChange,
    assignable,
    onCreate,
    onOpenEpic,
}: Omit<NewEpicDialogProps, "open">) {
    const titleRef = useRef<HTMLInputElement>(null)
    const project = projects.find((candidate) => candidate.project_id === projectId)
    const form = useApiForm<EpicDraft>({
        defaultValues: { title: "", description: "", hue: "indigo", lead_id: "", start_date: "", target_date: "" },
        submit: async ({ title, lead_id, start_date, target_date, ...rest }) => {
            const epic = await onCreate({
                ...rest,
                title: title.trim(),
                lead_id: lead_id || null,
                start_date: start_date || null,
                target_date: target_date || null,
            })
            toast.add({
                title: "Created epic",
                description: epic.title,
                type: "success",
                actionProps: { children: "Open", onClick: () => onOpenEpic(epic.epic_id) },
            })
            onOpenChange(false)
        },
    })
    const isSubmitting = useStore(form.store, (state) => state.isSubmitting)
    const hasTitle = useStore(form.store, (state) => state.values.title.trim().length > 0)

    return (
        <DialogShell
            open
            onOpenChange={onOpenChange}
            crumb={project?.name}
            title="New epic"
            width={DIALOG_WIDTH_PX}
            initialFocus={titleRef}
            onSubmit={() => submitApiForm(form)}
            primary={{ label: isSubmitting ? "Creating…" : "Create epic", disabled: !hasTitle || isSubmitting }}
        >
            <form.AppForm>
                <form.AppField name="title">
                    {(field) => <field.TextField label="Title" maxLength={MAX_TITLE_LENGTH} ref={titleRef} />}
                </form.AppField>
                <form.AppField name="description">
                    {(field) => (
                        <>
                            <DocumentEditor
                                value={field.state.value}
                                onCommit={field.handleChange}
                                handles={false}
                                minHeight="6rem"
                                placeholder="What outcome does this epic deliver?"
                                aria-label="Description"
                            />
                            <form.FieldServerError name="description" />
                        </>
                    )}
                </form.AppField>
                <form.AppField name="hue">
                    {(field) => (
                        <Field label="Color" group>
                            <HuePicker value={field.state.value} onChange={field.handleChange} />
                            <form.FieldServerError name="hue" />
                        </Field>
                    )}
                </form.AppField>
                <div className="flex flex-wrap items-center gap-1.5">
                    <ProjectPicker projects={projects} value={projectId} onChange={onProjectChange}>
                        <Chip
                            icon={project && <InitialMark name={project.name} hue={project.hue} />}
                            label={project?.name ?? "Project"}
                        />
                    </ProjectPicker>
                    <form.AppField name="lead_id">
                        {(field) => {
                            const lead = assignable.find(({ id }) => id === field.state.value)
                            return (
                                <PersonPicker
                                    value={lead?.id}
                                    people={assignable}
                                    noneLabel="No lead"
                                    placeholder="Set lead…"
                                    onChange={(personId) => field.handleChange(personId ?? "")}
                                >
                                    <Chip icon={<Person person={lead} size={16} />} label={lead?.name ?? "Lead"} />
                                </PersonPicker>
                            )
                        }}
                    </form.AppField>
                    <form.AppField name="start_date">
                        {(field) => (
                            <DatePicker
                                value={field.state.value || undefined}
                                onChange={(date) => field.handleChange(date ?? "")}
                                clearLabel="Remove start date"
                            >
                                <Chip
                                    icon={<CalendarRange />}
                                    label={field.state.value ? `Start ${shortDate(field.state.value)}` : "Start date"}
                                />
                            </DatePicker>
                        )}
                    </form.AppField>
                    <form.AppField name="target_date">
                        {(field) => (
                            <DatePicker
                                value={field.state.value || undefined}
                                onChange={(date) => field.handleChange(date ?? "")}
                                clearLabel="Remove target date"
                            >
                                <Chip
                                    icon={<CalendarDays />}
                                    label={field.state.value ? `Target ${shortDate(field.state.value)}` : "Target date"}
                                />
                            </DatePicker>
                        )}
                    </form.AppField>
                </div>
                <form.FieldServerError name="lead_id" />
                <form.FieldServerError name="start_date" />
                <form.FieldServerError name="target_date" />
                <form.FormError />
            </form.AppForm>
        </DialogShell>
    )
}
