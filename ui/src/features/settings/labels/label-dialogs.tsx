import { Radio } from "@base-ui/react/radio"
import { RadioGroup } from "@base-ui/react/radio-group"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { submitApiForm, useApiForm } from "@denrei/kit/components/app/form"
import { HuePicker } from "@denrei/kit/components/app/hue-picker"
import type { Hue } from "@denrei/kit/components/app/initial-mark"
import { HueDot } from "@denrei/kit/components/app/pills"
import { Field, inputClass } from "@denrei/kit/components/app/settings/controls"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { FieldError } from "@denrei/kit/components/ui/field"
import { useStore } from "@tanstack/react-form"
import { Check } from "lucide-react"
import { useRef, useState } from "react"
import type { LabelInput, WorkspaceLabel } from "@/features/issues"
import { apiErrorMessage } from "@/lib/api"

const DIALOG_WIDTH_PX = 480
const MAX_NAME_LENGTH = 64
const MAX_DESCRIPTION_LENGTH = 1000
const NO_GROUP = "__none__"

type LabelFormValues = { name: string; hue: Hue; group_name: string; description: string }

export type LabelDialogProps = {
    /** The label to edit; without it the dialog creates one. */
    label?: WorkspaceLabel
    group_name?: string
    groups: readonly string[]
    onSubmit: (input: LabelInput) => Promise<unknown>
    onClose: () => void
}

export function LabelDialog({ label, group_name, groups, onSubmit, onClose }: LabelDialogProps) {
    const form = useApiForm<LabelFormValues>({
        defaultValues: {
            name: label?.name ?? "",
            hue: label?.hue ?? "indigo",
            group_name: label?.group_name ?? group_name ?? "",
            description: label?.description ?? "",
        },
        submit: async (values) => {
            await onSubmit({
                name: values.name.trim(),
                hue: values.hue,
                group_name: values.group_name || null,
                description: values.description.trim(),
            })
            onClose()
        },
    })
    const isSubmitting = useStore(form.store, (state) => state.isSubmitting)
    const [idleLabel, busyLabel] = label ? ["Save", "Saving…"] : ["Create label", "Creating…"]
    const nameRef = useRef<HTMLInputElement>(null)

    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            title={label ? "Edit label" : "New label"}
            width={DIALOG_WIDTH_PX}
            onSubmit={() => submitApiForm(form)}
            primary={{ label: isSubmitting ? busyLabel : idleLabel, disabled: isSubmitting }}
            initialFocus={nameRef}
        >
            <form.AppField name="name">
                {(field) => <field.TextField label="Name" maxLength={MAX_NAME_LENGTH} ref={nameRef} />}
            </form.AppField>
            <form.AppField name="hue">
                {(field) => (
                    <Field label="Color" group>
                        <HuePicker value={field.state.value} onChange={field.handleChange} />
                    </Field>
                )}
            </form.AppField>
            <form.AppField name="group_name">
                {(field) => (
                    <Field group label="Group">
                        <OptionSelect
                            label="Group"
                            value={field.state.value || NO_GROUP}
                            options={[
                                { value: NO_GROUP, label: "No group" },
                                ...groups.map((group) => ({ value: group, label: group })),
                            ]}
                            onChange={(group) => field.handleChange(group === NO_GROUP ? "" : group)}
                        />
                    </Field>
                )}
            </form.AppField>
            <form.AppField name="description">
                {(field) => (
                    <Field label="Description">
                        <input
                            value={field.state.value}
                            onChange={(event) => field.handleChange(event.target.value)}
                            maxLength={MAX_DESCRIPTION_LENGTH}
                            placeholder="When to apply this label"
                            className={inputClass}
                        />
                    </Field>
                )}
            </form.AppField>
            <form.AppForm>
                <form.FormError />
            </form.AppForm>
        </DialogShell>
    )
}

export type MergeDialogProps = {
    source: WorkspaceLabel
    candidates: readonly WorkspaceLabel[]
    onMerge: (target: WorkspaceLabel) => Promise<unknown>
    onClose: () => void
}

export function MergeDialog({ source, candidates, onMerge, onClose }: MergeDialogProps) {
    const [target, setTarget] = useState<WorkspaceLabel>()
    const [error, setError] = useState<string>()
    const [isMerging, setMerging] = useState(false)

    const handle = {
        targetChange(label_id: unknown) {
            setTarget(candidates.find((candidate) => candidate.label_id === label_id))
        },
        async merge() {
            if (!target) return
            setMerging(true)
            try {
                await onMerge(target)
                onClose()
            } catch (failure) {
                setMerging(false)
                setError(apiErrorMessage(failure, "into_label_id"))
            }
        },
    }

    const options = candidates.map((candidate) => (
        <Radio.Root
            key={candidate.label_id}
            value={candidate.label_id}
            className="press-row flex h-item shrink-0 items-center gap-2.5 rounded-md px-2.5 text-left text-fg-secondary text-ui max-md:text-row outline-none hover:bg-band focus-visible:ring-2 focus-visible:ring-focus data-checked:bg-band data-checked:text-fg-primary"
        >
            <HueDot hue={candidate.hue} />
            <span className="flex-1 truncate">{candidate.name}</span>
            {candidate.group_name && (
                <span className="max-w-[40%] truncate text-fg-tertiary text-meta">{candidate.group_name}</span>
            )}
            <Radio.Indicator keepMounted={false}>
                <Check aria-hidden className="size-3.5 text-fg-primary" />
            </Radio.Indicator>
        </Radio.Root>
    ))

    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            title={`Merge “${source.name}” into…`}
            description={`Issues with “${source.name}” move to the chosen label, then “${source.name}” is deleted.`}
            width={DIALOG_WIDTH_PX}
            onSubmit={handle.merge}
            primary={{ label: isMerging ? "Merging…" : "Merge", disabled: !target || isMerging }}
        >
            {candidates.length > 0 ? (
                <RadioGroup
                    value={target?.label_id ?? ""}
                    onValueChange={handle.targetChange}
                    aria-label="Target label"
                    className="-mx-2.5 flex max-h-64 flex-col overflow-y-auto"
                >
                    {options}
                </RadioGroup>
            ) : (
                <p className="text-fg-tertiary text-ui">There is no other active label to merge into.</p>
            )}
            {error && <FieldError>{error}</FieldError>}
        </DialogShell>
    )
}

export type GroupDialogProps = {
    groups: readonly string[]
    onContinue: (group_name: string) => void
    onClose: () => void
}

export function GroupDialog({ groups, onContinue, onClose }: GroupDialogProps) {
    const form = useApiForm({
        defaultValues: { group_name: "" },
        submit: async ({ group_name }) => onContinue(group_name.trim()),
    })
    const nameRef = useRef<HTMLInputElement>(null)
    const nameError = (name: string) => {
        const wanted = name.trim().toLowerCase()
        if (!wanted) return "Enter a name"
        return groups.some((group) => group.toLowerCase() === wanted) ? "A group with this name exists" : undefined
    }

    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            title="New group"
            description="A group holds labels. Name it, then add its first label."
            width={DIALOG_WIDTH_PX}
            onSubmit={() => submitApiForm(form)}
            primary={{ label: "Continue" }}
            initialFocus={nameRef}
        >
            <form.AppField name="group_name" validators={{ onChange: ({ value }) => nameError(value) }}>
                {(field) => <field.TextField label="Name" maxLength={MAX_NAME_LENGTH} ref={nameRef} />}
            </form.AppField>
        </DialogShell>
    )
}
