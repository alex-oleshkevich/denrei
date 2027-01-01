import { FieldNote } from "@denrei/kit/components/app/auth-fields"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { FieldServerError, submitApiForm, useApiForm } from "@denrei/kit/components/app/form"
import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Chip } from "@denrei/kit/components/app/pills"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Textarea } from "@denrei/kit/components/ui/textarea"
import { useStore } from "@tanstack/react-form"
import { Box } from "lucide-react"
import { useId, useRef } from "react"
import { type ProjectData, ProjectPicker } from "@/features/projects"
import type { PlanSummary } from "../../plans-data"
import { DEVICE_SIZE, type Device, type Mockup, type ScreenContent } from "../design-types"
import type { NewMockup } from "./mockup-cache"
import { MOCKUP_TEMPLATES, partsOf } from "./mockup-templates"
import { MOCKUP_NAME_MAX_LENGTH } from "./mockups-data"
import { DEVICES } from "./mockups-search"

const DIALOG_WIDTH_PX = 520
const MAX_HTML_BYTES = 500_000

const DEVICE_OPTIONS = DEVICES.map((value) => ({
    value,
    label: `${DEVICE_SIZE[value].label}, ${DEVICE_SIZE[value].width} px`,
}))
const START_OPTIONS = [
    ...MOCKUP_TEMPLATES.map(({ value, label }) => ({ value: value as string, label })),
    { value: "html", label: "Pasted HTML" },
]

const contentOf = (start: string, html: string): ScreenContent =>
    start === "html"
        ? { parts: null, html }
        : { parts: partsOf(MOCKUP_TEMPLATES.find(({ value }) => value === start)?.nodes ?? []), html: null }

export type NewMockupDialogProps = {
    projects: readonly ProjectData[]
    /** The mockup goes into this plan, and into its project. */
    plan?: Pick<PlanSummary, "plan_id" | "title" | "project">
    onCreate: (input: NewMockup) => Promise<Mockup>
    onCreated: (mockup: Mockup) => void
    onClose: () => void
}

export function NewMockupDialog({ projects, plan, onCreate, onCreated, onClose }: NewMockupDialogProps) {
    const nameField = useRef<HTMLInputElement>(null)
    const htmlId = useId()
    const form = useApiForm({
        defaultValues: {
            name: "",
            device: "phone",
            project_id: plan?.project?.project_id ?? "",
            start: "blank",
            html: "",
        },
        submit: async ({ name, device, project_id, start, html }) => {
            const mockup = await onCreate({
                name: name.trim(),
                device: device as Device,
                project_id: project_id || null,
                plan_id: plan?.plan_id ?? null,
                content: contentOf(start, html),
            })
            onClose()
            onCreated(mockup)
        },
    })
    const { name, project_id, start, html } = useStore(form.store, (state) => state.values)
    const isSubmitting = useStore(form.store, (state) => state.isSubmitting)
    const project = projects.find((candidate) => candidate.project_id === project_id)
    const isTooLarge = start === "html" && new Blob([html]).size > MAX_HTML_BYTES
    const isIncomplete = !name.trim() || (start === "html" && !html.trim()) || isTooLarge

    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            crumb={plan?.title}
            title="New mockup"
            width={DIALOG_WIDTH_PX}
            initialFocus={nameField}
            onSubmit={() => submitApiForm(form)}
            primary={{ label: isSubmitting ? "Creating…" : "Create", disabled: isIncomplete || isSubmitting }}
        >
            <form.AppField name="name">
                {(field) => (
                    <field.TextField
                        ref={nameField}
                        label="Name"
                        placeholder="Offline banner"
                        autoComplete="off"
                        maxLength={MOCKUP_NAME_MAX_LENGTH}
                    />
                )}
            </form.AppField>
            <div className="flex flex-wrap items-center gap-controls-1.5">
                <form.AppField name="device">
                    {(field) => (
                        <OptionSelect
                            label="Device"
                            value={field.state.value}
                            options={DEVICE_OPTIONS}
                            onChange={field.handleChange}
                        />
                    )}
                </form.AppField>
                <form.AppField name="start">
                    {(field) => (
                        <OptionSelect
                            label="Start with"
                            value={field.state.value}
                            options={START_OPTIONS}
                            onChange={field.handleChange}
                        />
                    )}
                </form.AppField>
                {!plan && (
                    <form.AppField name="project_id">
                        {(field) => (
                            <ProjectPicker
                                projects={projects}
                                noneLabel="No project"
                                value={project_id}
                                onChange={field.handleChange}
                            >
                                <Chip
                                    icon={project ? <InitialMark name={project.name} hue={project.hue} /> : <Box />}
                                    label={project?.name ?? "No project"}
                                />
                            </ProjectPicker>
                        )}
                    </form.AppField>
                )}
            </div>
            <FieldServerError form={form} name="project_id" />
            {start === "html" && (
                <form.AppField name="html">
                    {(field) => (
                        <div className="flex flex-col gap-1.5">
                            <label htmlFor={htmlId} className="font-medium text-fg-secondary text-meta">
                                HTML
                            </label>
                            <Textarea
                                id={htmlId}
                                aria-describedby={`${htmlId}-note`}
                                aria-invalid={isTooLarge || undefined}
                                spellCheck={false}
                                value={field.state.value}
                                onChange={(event) => field.handleChange(event.target.value)}
                                placeholder="<h1>Today’s stops</h1>"
                                className="h-48 resize-none font-mono text-meta [field-sizing:fixed]"
                            />
                            <FieldNote
                                id={`${htmlId}-note`}
                                hint="It is only a picture: scripts, links and anything from the web do not work."
                                error={isTooLarge ? "The HTML is larger than 500 KB. Make it smaller." : undefined}
                            />
                        </div>
                    )}
                </form.AppField>
            )}
            <form.AppForm>
                <form.FormError />
            </form.AppForm>
        </DialogShell>
    )
}
